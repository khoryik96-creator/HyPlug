package database

import (
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func stdlibConfig(url string) (*pgx.ConnConfig, error) {
	cfg, err := pgxpool.ParseConfig(url) // leaves out what is for a pool (pool_max_conns)
	if err != nil {
		return nil, fmt.Errorf("database: invalid URL: %w", err)
	}
	return cfg.ConnConfig, nil
}
