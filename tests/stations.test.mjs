import test from "node:test";
import assert from "node:assert/strict";
import { newDraft } from "../lib/learning/domain.mjs";
import {
  validateStationPack,
  validateStation,
  validateSourcePublication,
} from "../lib/learning/stations.mjs";
import { stationUuid } from "../lib/learning/station-ids.mjs";
export const stationFixture = (number = 91) => ({
  stationId: `V2-문학-${number}`,
  category: "문학",
  volume: 1,
  pages: [21, 22, 23],
  filename: "검증용.pdf",
  hash: "a".repeat(64),
  originalStudent: "핵심 질문과 학생 활동 원문",
  teacherNotes: "관리자 전용 예상 답변",
  sourceReading: "원문 출처와 비영리 이용 조건",
  draft: {
    ...newDraft(),
    title: "검증용 정거장",
    slug: `station-test-${number}`,
    summary: "두 시점을 비교해요.",
    goals: ["근거를 설명해요."],
    stages: newDraft().stages.map((s) => ({
      ...s,
      body: "자료를 읽고 근거를 기록해요.",
    })),
  },
});
test("import rejects duplicate station identifiers and malformed provenance before any write", () => {
  const entry = stationFixture();
  assert.equal(validateStation(entry).draft.stages.length, 5);
  assert.throws(
    () =>
      validateStationPack({
        format: "astera-stations/v1",
        entries: [entry, entry],
      }),
    /중복/,
  );
  for (const bad of [
    { pages: [0] },
    { hash: "other" },
    { category: "unknown" },
    { teacherNotes: "a".repeat(18001) },
    { draft: { ...entry.draft, access: "public" } },
  ])
    assert.throws(() => validateStation({ ...entry, ...bad }));
  assert.equal(stationUuid(entry.stationId), stationUuid(entry.stationId));
  assert.notEqual(
    stationUuid(entry.stationId),
    stationUuid(entry.stationId + ":source"),
  );
});
test("source courses require explicit review and cannot enter the paid scope", () => {
  const lesson = { source: {}, draft: stationFixture().draft };
  assert.throws(() => validateSourcePublication(lesson), /검토/);
  assert.doesNotThrow(() =>
    validateSourcePublication({ ...lesson, review_status: "reviewed" }),
  );
  assert.throws(
    () =>
      validateSourcePublication({
        ...lesson,
        review_status: "reviewed",
        draft: { ...lesson.draft, access: "subscriber" },
      }),
    /비영리/,
  );
});
import {
  validateStationUpdatePack,
  mergeStationUpdate,
  sameStationContent,
  appendReviewNote,
} from "../lib/learning/stations.mjs";
const updateEntry = (id = "SCI-12") => ({
  stationId: id,
  content: {
    title: "외계행성은 어떻게 찾을까요?",
    summary: "별빛이 줄어드는 기록으로 행성 후보를 어떻게 가릴까요?",
    goals: ["• 후보와 확인을 구분할 수 있어요."],
    stages: ["질문", "개념", "탐색", "응용", "성찰"].map((s) => ({
      title: `${s} · 개정`,
      body: `${s} 안내`,
      prompt: `${s} 발문이에요.`,
    })),
  },
  reviewNote: "밝기 기록은 가상 자료예요.",
});
test("update packs only rewrite wording and keep every other draft field", () => {
  const pack = validateStationUpdatePack({
    format: "astera-stations-update/v1",
    label: "1–3권 반영 개정",
    entries: [updateEntry(), updateEntry("V2-문학-01")],
  });
  assert.equal(pack.entries.length, 2);
  assert.throws(
    () =>
      validateStationUpdatePack({
        format: "astera-stations-update/v1",
        label: "x",
        entries: [updateEntry(), updateEntry()],
      }),
    /중복/,
  );
  assert.throws(() =>
    validateStationUpdatePack({ format: "astera-stations/v1", label: "x", entries: [updateEntry()] }),
  );
  const bad = updateEntry();
  bad.content.stages.pop();
  assert.throws(() =>
    validateStationUpdatePack({ format: "astera-stations-update/v1", label: "x", entries: [bad] }),
  );
  const draft = { ...stationFixture().draft, readingDeck: undefined };
  const merged = mergeStationUpdate(draft, pack.entries[0].content);
  assert.equal(merged.slug, draft.slug);
  assert.equal(merged.access, draft.access);
  assert.deepEqual(merged.materials, draft.materials);
  assert.equal(merged.stages[2].id, "explore");
  assert.equal(merged.stages[2].minutes, 8);
  assert.equal(merged.stages[2].body, "탐색 안내");
  assert.ok(sameStationContent(merged, pack.entries[0].content));
  assert.ok(!sameStationContent(draft, pack.entries[0].content));
  const notes = appendReviewNote("기존 메모", "개정", "확인할 것");
  assert.match(notes, /기존 메모\n\n\[개정 · 추가 확인\] 확인할 것/);
  assert.equal(appendReviewNote(notes, "개정", "확인할 것"), notes);
  assert.equal(appendReviewNote("메모", "개정", ""), "메모");
});
import { validateFigures } from "../lib/learning/domain.mjs";
test("stage figures are small data images with alt text, one per stage", () => {
  const svg = "data:image/svg+xml;base64," + Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>").toString("base64");
  const ok = validateFigures([{ stage: 2, src: svg, alt: "막대그래프예요.", caption: "가상 자료" }]);
  assert.equal(ok[0].stage, 2);
  assert.throws(() => validateFigures([{ stage: 2, src: "https://example.com/a.png", alt: "x" }]));
  assert.throws(() => validateFigures([{ stage: 2, src: svg, alt: "" }]));
  assert.throws(() => validateFigures([{ stage: 1, src: svg, alt: "a" }, { stage: 1, src: svg, alt: "b" }]));
  assert.throws(() => validateFigures([{ stage: 1, src: "data:image/svg+xml;base64," + "A".repeat(95000), alt: "a" }]));
  const entry = updateEntry();
  entry.content.figures = [{ stage: 2, src: svg, alt: "그림 설명이에요.", caption: "" }];
  const pack = validateStationUpdatePack({ format: "astera-stations-update/v1", label: "그림", entries: [entry] });
  const merged = mergeStationUpdate({ ...stationFixture().draft }, pack.entries[0].content);
  assert.equal(merged.figures.length, 1);
  assert.ok(sameStationContent(merged, pack.entries[0].content));
});
