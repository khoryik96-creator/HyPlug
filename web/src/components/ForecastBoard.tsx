// Each candidate behind a month's forecast and pipeline, per recruiter
// (1.239.0): the job, the stage (Final Interview, Offer, Placed...), the fee
// a placement would bring and the forecast, worked out from it at the stage's
// weight unless typed over. Owners and admins see every recruiter; a
// recruiter sees their own. Values only for those who may see fees.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, ApiError, type Schemas, unwrap } from "../api/client";
import { formatMoney } from "../labels";
import { ErrorMessage } from "./ErrorMessage";
import { monthName } from "./RevenueForecast";
import "./forecast-board.css";

type Board = Schemas["ForecastBoard"];
type Row = Schemas["ForecastBoardRow"];
type Total = Schemas["ForecastTotal"];

const money = (ts: Total[], pick: "expected" | "full") => ts.map((t) => formatMoney(t[pick], t.currency)).join(", ") || "–";

const NO_VALUE: Record<Schemas["ForecastGapReason"], string> = {
  no_salary_budget: "No value: the job has no monthly or yearly salary budget",
  no_terms: "No value: the client has no terms of business with a fee",
  no_rate: "No value: none of the client's rates fits the job's salary",
};

/** "2 Final Interview · 1 Offer": how many candidates are at each stage, nearest a fee first (the rows' order). */
export function stageCounts(rows: Row[]): string {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.stageLabel, (counts.get(r.stageLabel) ?? 0) + 1);
  return [...counts].map(([label, n]) => `${String(n)} ${label}`).join(" · ");
}

/** An amount as typed ("12,000" or "12000.5"), as the API takes it, or null when it is not one. */
export function typedAmount(text: string): string | null {
  const plain = text.replace(/[,\s]/g, "");
  return /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/.test(plain) ? plain : null;
}

/** The currencies on the board, the most used first, then the common ones. */
export function boardCurrencies(board: Board): string[] {
  const count = new Map<string, number>();
  for (const r of board.recruiters) for (const x of r.rows) if (x.currency) count.set(x.currency, (count.get(x.currency) ?? 0) + 1);
  const used = [...count].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  return [...new Set([...used, "MYR", "SGD", "USD"])];
}

function Forecast({ row, board }: { row: Row; board: Board }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<string | null>(null);
  // A fee's own currency; with no value, the one chosen (the board's most used unless changed).
  const [chosen, setChosen] = useState<string | null>(null);
  const currency = (row.value === null ? chosen ?? row.currency : row.currency) ?? boardCurrencies(board)[0] ?? "MYR";
  const done = async () => { setDraft(null); await queryClient.invalidateQueries({ queryKey: ["reports", "forecast"] }); };
  const save = useMutation({
    mutationFn: async (amount: string) => {
      unwrap(await api.PUT("/v1/reports/forecast/candidates/{applicationId}", { params: { path: { applicationId: row.applicationId } }, body: { amount, currency, version: row.version } }));
    },
    onSuccess: done,
  });
  const reset = useMutation({
    mutationFn: async () => {
      unwrap(await api.DELETE("/v1/reports/forecast/candidates/{applicationId}", { params: { path: { applicationId: row.applicationId } } }));
    },
    onSuccess: done,
  });
  if (draft !== null) {
    const amount = typedAmount(draft);
    return (
      <form className="forecast-edit" onSubmit={(e) => { e.preventDefault(); if (amount !== null) save.mutate(amount); }}>
        {row.value === null
          ? (
            <select aria-label={`Currency of ${row.candidateName}'s forecast`} value={currency} onChange={(e) => { setChosen(e.target.value); }}>
              {boardCurrencies(board).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )
          : <span className="muted small">{currency}</span>}
        <input autoFocus inputMode="decimal" aria-label={`${row.candidateName}'s forecast`} value={draft}
          onChange={(e) => { setDraft(e.target.value); }} onKeyDown={(e) => { if (e.key === "Escape") setDraft(null); }} />
        <button type="submit" disabled={amount === null || save.isPending}>Save</button>
        <button type="button" className="link" onClick={() => { setDraft(null); }}>Cancel</button>
        <ErrorMessage error={save.error}>
          {/* Moved since the board was loaded: the row as it is now, to type again. */}
          {save.error instanceof ApiError && save.error.code === "FORECAST_STALE" && (
            <button type="button" className="link" onClick={() => { save.reset(); void done(); }}>Reload</button>
          )}
        </ErrorMessage>
      </form>
    );
  }
  return (
    <div className="forecast-cell">
      <span className="forecast-amount">
        <strong>{row.forecast !== null && row.currency ? formatMoney(row.forecast, row.currency) : "–"}</strong>
        {row.typed && <span className="badge typed" title="Typed over the worked-out forecast; it holds until the candidate is moved">typed</span>}
      </span>
      {row.typed && row.worked !== null && row.currency && <span className="muted small">worked out {formatMoney(row.worked, row.currency)}</span>}
      {board.mayType && (
        <span className="forecast-actions">
          <button type="button" className="link"
            aria-label={row.forecast === null ? `Type a forecast for ${row.candidateName}` : `Change ${row.candidateName}'s forecast`}
            onClick={() => { setDraft(row.forecast ?? ""); }}>{row.forecast === null ? "Type a forecast" : "Change"}</button>
          {row.typed && (
            <button type="button" className="link" disabled={reset.isPending} aria-label={`Reset ${row.candidateName}'s forecast to the worked-out one`}
              onClick={() => { reset.mutate(); }}>Reset</button>
          )}
        </span>
      )}
      <ErrorMessage error={reset.error} />
    </div>
  );
}

function Value({ row }: { row: Row }) {
  if (row.value !== null && row.currency) {
    return (
      <>
        {formatMoney(row.value, row.currency)}
        {row.valueFrom === "placement" && <span className="muted small">recorded on the placement</span>}
      </>
    );
  }
  return <span className="muted small">{row.gap ? NO_VALUE[row.gap] : "–"}</span>;
}

function Recruiter({ r, board }: { r: Board["recruiters"][number]; board: Board }) {
  return (
    <section className="forecast-recruiter" aria-label={r.recruiterName ?? "No recruiter"}>
      <div className="forecast-recruiter-head">
        <h4>{r.recruiterName ?? "No recruiter"}</h4>
        <span className="muted small">{stageCounts(r.rows)}</span>
        {board.moneyShown && (
          <span className="forecast-totals">
            <span>Forecast <strong>{money(r.totals, "expected")}</strong></span>
            <span className="muted">Pipeline value {money(r.totals, "full")}</span>
          </span>
        )}
      </div>
      <div className="table-scroll"><table className={board.moneyShown ? "with-money" : undefined}>
        <colgroup>
          <col className="c-candidate" /><col className="c-job" /><col className="c-stage" />
          {board.moneyShown && <><col className="c-value" /><col className="c-weight" /><col className="c-forecast" /></>}
        </colgroup>
        <thead>
          <tr><th>Candidate</th><th>Job</th><th>Stage</th>{board.moneyShown && <><th>Value</th><th>Weight</th><th>Forecast</th></>}</tr>
        </thead>
        <tbody>
          {r.rows.map((row) => (
            <tr key={row.applicationId}>
              <td><a href={`#/candidates/${row.candidateId}`}>{row.candidateName}</a></td>
              <td><a href={`#/jobs/${row.jobId}`}>{row.jobTitle}</a><span className="muted small">{row.companyName}</span></td>
              <td><span className={`badge ${row.stage}`}>{row.stageLabel}</span></td>
              {board.moneyShown && (
                <>
                  <td className="nowrap forecast-value"><Value row={row} /></td>
                  <td>{row.percent}%</td>
                  <td><Forecast row={row} board={board} /></td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}

/** The board, for a month chosen from this one on; team: every recruiter (else your own candidates). */
export function ForecastBoard({ team }: { team: boolean }) {
  const [month, setMonth] = useState<string | null>(null);
  const board = useQuery({
    queryKey: ["reports", "forecast", "board", month],
    queryFn: async () => unwrap(await api.GET("/v1/reports/forecast/candidates", { params: { query: { month: month ?? undefined } } })),
  });
  const b = board.data;
  return (
    <section className="panel forecast-board" aria-label="Forecast by candidate">
      <div className="row spread">
        <h3>{team ? "Each recruiter's candidates" : "Your candidates in the forecast"}</h3>
        {b && (
          <div className="row" role="group" aria-label="Month">
            {b.months.map((m) => (
              <button key={m} type="button" className="choice-pill" aria-pressed={m === b.month} onClick={() => { setMonth(m); }}>{monthName(m)}</button>
            ))}
          </div>
        )}
      </div>
      <ErrorMessage error={board.error} />
      {b && (
        <>
          <p className="muted small">
            Candidates whose fee is expected in {monthName(b.month)}, nearest a fee first.{" "}
            {b.moneyShown
              ? "The forecast is the value at the stage's weight unless typed over; a typed forecast holds until the candidate is moved on the pipeline."
              : "Values and forecasts are hidden: they need permission to see fees."}
          </p>
          {b.recruiters.length === 0
            ? <p className="muted">No candidate is expected to bring a fee in {monthName(b.month)}.</p>
            : b.recruiters.map((r) => <Recruiter key={r.recruiterId ?? "none"} r={r} board={b} />)}
        </>
      )}
    </section>
  );
}
