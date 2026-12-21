import { validateDraft, validateFigures } from "./domain.mjs";
import { requireReviewChecks } from "./review.mjs";
export const STATION_FORMAT = "astera-stations/v1";
export const SOURCE_CATEGORIES = [
  "문학",
  "생활문화",
  "예술",
  "철학",
  "과학",
  "인문교양",
  "현대 문화",
  "현대 예술",
  "현대 철학",
  "현대 문학",
  "현대 인문학",
  "현대 과학",
  "현대 기술",
];
const fail = (message) => {
  throw new Error(message);
};
function text(value, max, name) {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    fail(`${name} 형식을 확인해주세요.`);
  return value.trim();
}
export function validateStation(input) {
  if (!input || typeof input !== "object") fail("정거장 자료를 확인해주세요.");
  const stationId = text(input.stationId, 60, "정거장 ID");
  if (!/^(?:V2-[가-힣]+|[A-Z]{3})-\d{2}$/.test(stationId))
    fail("정거장 ID 형식을 확인해주세요.");
  if (
    !SOURCE_CATEGORIES.includes(input.category) ||
    ![1, 2, 3].includes(input.volume)
  )
    fail("원문 분야와 권을 확인해주세요.");
  if (
    !Array.isArray(input.pages) ||
    !input.pages.length ||
    input.pages.length > 20 ||
    input.pages.some((p) => !Number.isInteger(p) || p < 1 || p > 1600)
  )
    fail("원문 쪽수를 확인해주세요.");
  const draft = validateDraft(input.draft);
  if (draft.materials.length || draft.access !== "member")
    fail("가져오는 초안은 회원 공개 설정과 빈 자료 목록으로 준비해주세요.");
  if (!/^[a-f0-9]{64}$/.test(input.hash)) fail("원문 식별값을 확인해주세요.");
  return {
    stationId,
    category: input.category,
    volume: input.volume,
    pages: input.pages,
    filename: text(input.filename, 200, "원문 파일명"),
    hash: input.hash,
    draft,
    originalStudent: text(input.originalStudent, 18000, "학생판 원문"),
    teacherNotes: text(input.teacherNotes, 18000, "교사판"),
    sourceReading: text(input.sourceReading, 18000, "출처·권리"),
  };
}
export function validateStationPack(input) {
  if (
    input?.format !== STATION_FORMAT ||
    !Array.isArray(input.entries) ||
    !input.entries.length ||
    input.entries.length > 570
  )
    fail("ASTERA 정거장 변환 파일을 선택해주세요.");
  const entries = input.entries.map(validateStation);
  if (new Set(entries.map((e) => e.stationId)).size !== entries.length)
    fail("중복된 정거장 ID가 있어요.");
  return { format: STATION_FORMAT, entries };
}
// 이미 가져온 정거장의 초안 문구만 고치는 개정 파일.
// 원문·출처·자료 연결·주소·공개 범위·발행본은 건드리지 않아요.
export const STATION_UPDATE_FORMAT = "astera-stations-update/v1";
const STATION_ID = /^(?:V2-[가-힣]+|[A-Z]{3})-\d{2}$/;
export function validateStationUpdate(input) {
  if (!input || typeof input !== "object") fail("개정 자료를 확인해주세요.");
  const stationId = text(input.stationId, 60, "정거장 ID");
  if (!STATION_ID.test(stationId)) fail("정거장 ID 형식을 확인해주세요.");
  const c = input.content;
  if (!c || typeof c !== "object" || Array.isArray(c))
    fail(`${stationId}: 개정 내용을 확인해주세요.`);
  if (!Array.isArray(c.goals) || !c.goals.length || c.goals.length > 8)
    fail(`${stationId}: 학습 목표를 확인해주세요.`);
  if (!Array.isArray(c.stages) || c.stages.length !== 5)
    fail(`${stationId}: 5단계 내용을 확인해주세요.`);
  const note =
    input.reviewNote === undefined || input.reviewNote === ""
      ? ""
      : text(input.reviewNote, 1000, "추가 확인 메모");
  return {
    stationId,
    content: {
      ...(c.figures !== undefined && { figures: validateFigures(c.figures) }),
      title: text(c.title, 150, "주제명"),
      summary: text(c.summary, 500, "소개"),
      goals: c.goals.map((g) => text(g, 300, "학습 목표")),
      stages: c.stages.map((s, i) => ({
        title: text(s?.title, 150, `${i + 1}단계 제목`),
        body: text(s?.body, 6000, `${i + 1}단계 안내`),
        prompt: text(s?.prompt, 500, `${i + 1}단계 질문`),
      })),
    },
    reviewNote: note,
  };
}
export function validateStationUpdatePack(input) {
  if (
    input?.format !== STATION_UPDATE_FORMAT ||
    !Array.isArray(input.entries) ||
    !input.entries.length ||
    input.entries.length > 570
  )
    fail("ASTERA 정거장 개정 파일을 선택해주세요.");
  if (typeof input.label !== "string" || !input.label.trim() || input.label.length > 80)
    fail("개정 이름을 확인해주세요.");
  const entries = input.entries.map(validateStationUpdate);
  if (new Set(entries.map((e) => e.stationId)).size !== entries.length)
    fail("중복된 정거장 ID가 있어요.");
  return { format: STATION_UPDATE_FORMAT, label: input.label.trim(), entries };
}
// 기존 초안에 개정 문구를 합쳐요. 주소·분야·연령·공개 범위·자료·읽기 카드는 그대로 둬요.
export function mergeStationUpdate(draft, content) {
  return validateDraft({
    ...draft,
    title: content.title,
    summary: content.summary,
    goals: content.goals,
    stages: draft.stages.map((stage, i) => ({
      ...stage,
      title: content.stages[i].title,
      body: content.stages[i].body,
      prompt: content.stages[i].prompt,
    })),
    ...(content.figures !== undefined && { figures: content.figures }),
  });
}
export function sameStationContent(draft, content) {
  return (
    draft.title === content.title &&
    draft.summary === content.summary &&
    JSON.stringify(draft.goals) === JSON.stringify(content.goals) &&
    draft.stages.every(
      (s, i) =>
        s.title === content.stages[i].title &&
        s.body === content.stages[i].body &&
        s.prompt === content.stages[i].prompt,
    ) &&
    (content.figures === undefined ||
      JSON.stringify(draft.figures ?? []) === JSON.stringify(content.figures))
  );
}
export function appendReviewNote(teacherNotes, label, note) {
  const base = teacherNotes || "";
  if (!note) return base;
  const block = `[${label} · 추가 확인] ${note}`;
  if (base.includes(block)) return base;
  const next = base ? `${base}\n\n${block}` : block;
  return next.length > 18000 ? base : next;
}
export function validateTeacherNotes(value) {
  if (typeof value !== "string" || value.length > 18000)
    fail("교사용 메모는 18,000자까지 입력해주세요.");
  return value.trim();
}
export function validateSourcePublication(lesson) {
  if (!lesson.source) return;
  if (lesson.review_status !== "reviewed")
    fail("교사용 발문·검수 사항과 출처를 확인하고 검토 완료를 저장해주세요.");
  if (lesson.review_checks) requireReviewChecks(lesson.review_checks);
  if (lesson.draft.access === "subscriber")
    fail(
      "이 원문은 비영리 이용 조건을 포함하므로 멤버십 전용으로 발행할 수 없어요.",
    );
}
