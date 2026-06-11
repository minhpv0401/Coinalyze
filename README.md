# Coinalyze MCP Server

A [Model Context Protocol](https://modelcontextprotocol.io) server that exposes the
[Coinalyze REST API v1](https://api.coinalyze.net/v1/doc/) as MCP tools, so Claude
(or any MCP-compatible client) can query crypto derivatives data (open interest,
funding rates, liquidations, OHLCV…) directly.

## Features

- **All 12 official Coinalyze v1 endpoints** wired up 1-to-1 as MCP tools.
- **Built-in rate limiting** — caps outgoing requests at 40/min (Coinalyze's limit)
  and respects `429` responses by reading the `Retry-After` header before retrying.
- **Type-safe inputs** with JSON Schema validation per tool.
- **API key kept in `.env`** — never committed to git.

## Project structure

```
.
├── src/
│   ├── index.ts     # MCP server entrypoint (stdio transport)
│   ├── client.ts    # Axios-based Coinalyze client + rate limiter + 429 handling
│   └── tools.ts     # Tool definitions and input validation for all 12 endpoints
├── .env             # Local secrets (gitignored) — holds COINALYZE_API_KEY
├── .env.example     # Template for .env
├── package.json
├── tsconfig.json
└── README.md
```

## Setup

```bash
npm install
cp .env.example .env   # then edit .env and set your COINALYZE_API_KEY
npm run build
npm start
```

### Environment variables

| Name                 | Required | Description                                     |
| -------------------- | -------- | ----------------------------------------------- |
| `COINALYZE_API_KEY`  | yes      | Your Coinalyze API key. Sent as `api_key` header. |

## Tools

All 12 tools map 1-to-1 with the official Coinalyze v1 endpoints.

### Market data

| Tool             | Endpoint           | Description                                      |
| ---------------- | ------------------ | ------------------------------------------------ |
| `exchanges`      | `/exchanges`       | List all supported exchanges.                    |
| `future_markets` | `/future-markets`  | List all futures markets (perps + dated).        |
| `spot_markets`   | `/spot-markets`    | List all spot markets.                           |

### Current data

| Tool                     | Endpoint                    | Description                                                |
| ------------------------ | --------------------------- | ---------------------------------------------------------- |
| `open_interest`          | `/open-interest`            | Current open interest for given symbols (max 20).          |
| `funding_rate`           | `/funding-rate`             | Current funding rate for given perpetual symbols (max 20). |
| `predicted_funding_rate` | `/predicted-funding-rate`   | Next (predicted) funding rate for perpetuals.              |

### Historical data

All historical tools require: `symbols` (comma-separated, **max 20**),
`interval` (e.g. `1min`, `5min`, `15min`, `30min`, `1hour`, `2hour`, `4hour`,
`6hour`, `12hour`, `daily`), `from` and `to` (Unix timestamp in **seconds**).

| Tool                              | Endpoint                            | Description                                            |
| --------------------------------- | ----------------------------------- | ------------------------------------------------------ |
| `open_interest_history`           | `/open-interest-history`            | Historical open interest (OHLC per interval).          |
| `funding_rate_history`            | `/funding-rate-history`             | Historical funding rate (OHLC per interval).           |
| `predicted_funding_rate_history`  | `/predicted-funding-rate-history`   | Historical predicted funding rate.                     |
| `liquidation_history`             | `/liquidation-history`              | Historical long/short liquidation totals per interval. |
| `long_short_ratio_history`        | `/long-short-ratio-history`         | Historical long/short ratio per interval.              |
| `ohlcv_history`                   | `/ohlcv-history`                    | Historical OHLCV candles.                              |

## Rate limiting

The client maintains a rolling 60-second window and never issues more than
**40 requests/minute**. If Coinalyze still returns `429`, the client reads the
`Retry-After` header (numeric seconds or HTTP-date) and waits the indicated
duration before retrying, with exponential backoff as a fallback.

## Use with Claude Desktop

Add this to your `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "coinalyze": {
      "command": "node",
      "args": ["/absolute/path/to/Coinalyze-MCP-Claude-Code/dist/index.js"],
      "env": {
        "COINALYZE_API_KEY": "your-key-here"
      }
    }
  }
}
```

## License

MIT
