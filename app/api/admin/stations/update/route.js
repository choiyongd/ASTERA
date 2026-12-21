import { stationUuid } from "@/lib/learning/station-ids.mjs";
import { doc, runTransaction } from "firebase/firestore";
import { learningAction, readJson, LearningError } from "@/lib/learning/server";
import {
  STATION_UPDATE_FORMAT,
  validateStationUpdate,
  mergeStationUpdate,
  sameStationContent,
  appendReviewNote,
} from "@/lib/learning/stations.mjs";
export const maxDuration = 60;
const HISTORY_LIMIT = 5;
// 이미 가져온 정거장 초안의 문구만 개정해요.
// - 검토 완료(reviewed)한 정거장은 건드리지 않아요.
// - 발행본(learning_releases·learning_catalog)은 바꾸지 않아요. 관리자가 다시 발행해야 학습창에 반영돼요.
// - 바꾸기 전 문구를 update_history에 남겨 되돌릴 수 있게 해요.
export async function POST(request) {
  return learningAction(request, async ({ db }) => {
    const input = await readJson(request);
    if (
      input.format !== STATION_UPDATE_FORMAT ||
      !Array.isArray(input.entries) ||
      !input.entries.length ||
      input.entries.length > 10
    )
      throw new LearningError("한 번에 정거장 10개까지 개정할 수 있어요.");
    if (typeof input.label !== "string" || !input.label.trim() || input.label.length > 80)
      throw new LearningError("개정 이름을 확인해주세요.");
    const label = input.label.trim();
    const entries = input.entries.map(validateStationUpdate);
    if (new Set(entries.map((e) => e.stationId)).size !== entries.length)
      throw new LearningError("중복된 정거장이 있어요.");
    return runTransaction(db.firestore, async (tx) => {
      const refs = entries.map((e) =>
        doc(db.firestore, "learning_lessons", stationUuid(e.stationId)),
      );
      const snaps = await Promise.all(refs.map((r) => tx.get(r)));
      const date = new Date().toISOString();
      const results = entries.map((e, i) => {
        const snap = snaps[i];
        if (!snap.exists()) return { stationId: e.stationId, status: "missing" };
        const lesson = snap.data();
        if (lesson.source?.station_id !== e.stationId)
          return { stationId: e.stationId, id: snap.id, status: "conflict" };
        if (lesson.review_status === "reviewed")
          return { stationId: e.stationId, id: snap.id, status: "reviewed" };
        if (sameStationContent(lesson.draft, e.content))
          return { stationId: e.stationId, id: snap.id, status: "unchanged" };
        let draft;
        try {
          draft = mergeStationUpdate(lesson.draft, e.content);
        } catch (error) {
          return { stationId: e.stationId, id: snap.id, status: "invalid", message: error.message };
        }
        const previous = {
          label,
          replaced_at: date,
          revision: lesson.revision,
          title: lesson.draft.title,
          summary: lesson.draft.summary,
          goals: lesson.draft.goals,
          stages: lesson.draft.stages.map(({ title, body, prompt }) => ({ title, body, prompt })),
        };
        tx.set(refs[i], {
          ...lesson,
          draft,
          teacher_notes: appendReviewNote(lesson.teacher_notes, label, e.reviewNote),
          update_history: [...(lesson.update_history || []), previous].slice(-HISTORY_LIMIT),
          revision: lesson.revision + 1,
          updated_at: date,
        });
        return {
          stationId: e.stationId,
          id: snap.id,
          status: "updated",
          published: Boolean(lesson.last_version),
          readingDeck: Boolean(lesson.draft.readingDeck),
        };
      });
      return { results };
    });
  });
}
