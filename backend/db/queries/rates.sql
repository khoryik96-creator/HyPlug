-- Queries owned by the rates module. exchange_rate is the same for every
-- company (no tenant_id); it is written only through exchange_rate_save().

-- name: ListExchangeRates :many
SELECT currency, unit, rate::text AS rate, rate_date, fetched_at FROM exchange_rate ORDER BY currency;

-- name: SaveExchangeRate :exec
SELECT exchange_rate_save(@currency::text, @unit::int, CAST(@rate::text AS numeric), @rate_date::date);

-- When the next fetch is due; no row when one is already queued (other than
-- the running job asking).
-- name: FetchDue :one
SELECT due::timestamptz FROM (SELECT exchange_rate_fetch_due(sqlc.narg(running)::text) AS due) d WHERE due IS NOT NULL;

-- The company whose queue runs the fetch; no row when there is none yet.
-- name: FetchTenant :one
SELECT tenant_id::text FROM (SELECT exchange_rate_fetch_tenant() AS tenant_id) t WHERE tenant_id IS NOT NULL;
