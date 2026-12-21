"use client";
import { useRef, useState } from "react";
import {
  validateStationUpdatePack,
  STATION_UPDATE_FORMAT,
} from "@/lib/learning/stations.mjs";
import { learningRequest } from "@/lib/learning/client";

const STATUS = {
  updated: "개정함",
  unchanged: "같은 내용",
  reviewed: "검토 완료라 유지",
  missing: "아직 가져오지 않음",
  conflict: "다른 자료와 충돌",
  invalid: "형식 오류",
};

export default function StationUpdater() {
  const [pack, setPack] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [results, setResults] = useState([]),
    [cursor, setCursor] = useState(0);
  const stop = useRef(false);
  async function choose(event) {
    const file = event.target.files?.[0];
    setError("");
    setPack(null);
    setCursor(0);
    setResults([]);
    if (!file) return;
    try {
      if (file.size > 20 * 1024 * 1024)
        throw Error("20MB 이하의 개정 JSON 파일을 선택해주세요.");
      setPack(validateStationUpdatePack(JSON.parse(await file.text())));
    } catch (e) {
      setError(e.message);
    }
  }
  async function start() {
    setBusy(true);
    setError("");
    stop.current = false;
    try {
      // 그림이 든 정거장은 요청 크기 제한 때문에 하나씩 보내요.
      let i = cursor;
      while (i < pack.entries.length) {
        if (stop.current) break;
        const heavy = (k) => Boolean(pack.entries[k].content.figures?.length);
        let n = 1;
        if (!heavy(i))
          while (n < 5 && i + n < pack.entries.length && !heavy(i + n)) n++;
        const result = await learningRequest("/api/admin/stations/update", {
          format: STATION_UPDATE_FORMAT,
          label: pack.label,
          entries: pack.entries.slice(i, i + n),
        });
        setResults((old) => [...old, ...result.results]);
        i += n;
        setCursor(i);
      }
    } catch (e) {
      setError(e.message + " 다시 누르면 마지막 확인 지점부터 이어갑니다.");
    } finally {
      setBusy(false);
    }
  }
  const counts = results.reduce(
    (o, r) => ((o[r.status] = (o[r.status] || 0) + 1), o),
    {},
  );
  const published = results.filter((r) => r.status === "updated" && r.published);
  const decks = results.filter((r) => r.status === "updated" && r.readingDeck);
  const attention = results.filter((r) =>
    ["missing", "conflict", "invalid", "reviewed"].includes(r.status),
  );
  return (
    <section className="learning-panel" aria-labelledby="station-update-title">
      <h2 id="station-update-title">03. 가져온 정거장 문구 개정</h2>
      <p className="learning-hint">
        이미 등록한 정거장의 주제명·소개·학습 목표·5단계 안내와 질문만 개정
        파일의 문구로 바꿔요. 주소·공개 범위·원문·출처·연결 자료·읽기 카드는
        그대로 두고, 바꾸기 전 문구는 자료마다 최근 5번까지 보관해요.
      </p>
      <p className="learning-note">
        검토 완료로 표시한 정거장은 바꾸지 않아요. 이미 발행한 정거장도 학습창의
        발행본은 그대로이며, 개정된 초안을 확인하고 다시 발행해야 반영돼요.
      </p>
      <label className="learning-upload">
        정거장 개정 JSON 선택
        <input
          type="file"
          accept=".json,application/json"
          onChange={choose}
          disabled={busy}
        />
        <small>astera-stations-update/v1 · 최대 570개</small>
      </label>
      {error && (
        <p role="alert" className="learning-error">
          {error}
        </p>
      )}
      {pack && (
        <>
          <p>
            <b>
              {pack.label} · {pack.entries.length}개 정거장
            </b>
          </p>
          <details>
            <summary>개정할 주제 확인</summary>
            <ol className="learning-import-preview">
              {pack.entries.map((e) => (
                <li key={e.stationId}>
                  {e.stationId} · {e.content.title}
                </li>
              ))}
            </ol>
          </details>
          <div className="learning-actions">
            <button
              className="learning-button"
              disabled={busy || cursor === pack.entries.length}
              onClick={start}
            >
              {busy ? "개정 중…" : cursor ? "개정 이어가기" : "초안 문구 개정"}
            </button>
            {busy && (
              <button
                className="learning-button secondary"
                onClick={() => {
                  stop.current = true;
                }}
              >
                현재 묶음 후 멈추기
              </button>
            )}
          </div>
          <progress
            className="learning-import-progress"
            value={cursor}
            max={pack.entries.length}
            aria-label="정거장 개정 진행률"
          />
          <p role="status">
            {cursor} / {pack.entries.length}개 확인 ·{" "}
            {Object.entries(STATUS)
              .filter(([k]) => counts[k])
              .map(([k, v]) => `${v} ${counts[k]}`)
              .join(" · ") || "대기 중"}
            {cursor === pack.entries.length ? " · 확인 완료" : ""}
          </p>
        </>
      )}
      {!!published.length && (
        <details>
          <summary>
            다시 발행해야 학습창에 반영되는 정거장 {published.length}개
          </summary>
          <ul>
            {published.map((r) => (
              <li key={r.stationId}>{r.stationId}</li>
            ))}
          </ul>
        </details>
      )}
      {!!decks.length && (
        <details>
          <summary>
            '그림과 함께 읽는 카드'가 있는 정거장 {decks.length}개 · 개념 단계에는 기존 카드가 먼저 보여요
          </summary>
          <p className="learning-hint">
            새 개념 문구를 보이게 하려면 편집 화면에서 읽기 카드를 새 문구에 맞게 고치거나 지워주세요.
          </p>
          <ul>
            {decks.map((r) => (
              <li key={r.stationId}>{r.stationId}</li>
            ))}
          </ul>
        </details>
      )}
      {!!attention.length && (
        <div role="alert">
          <p>개정하지 않은 정거장이 있어요. 개별로 확인해주세요.</p>
          <ul>
            {attention.map((r) => (
              <li key={r.stationId}>
                {r.stationId} · {STATUS[r.status]}
                {r.message ? ` (${r.message})` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
