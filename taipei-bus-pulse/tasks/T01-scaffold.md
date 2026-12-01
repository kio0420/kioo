# T01 專案骨架

**目標**：建立可以安裝、測試、lint 的空專案，讓之後的任務都有一致的基礎。

**相依**：無

**會動到的檔案**：`pyproject.toml`、`uv.lock`、`.gitignore`、`.python-version`、`.github/workflows/ci.yml`、`src/tbp/__init__.py`、`src/tbp/config.py`、`src/tbp/cli.py`、`tests/conftest.py`、`tests/test_smoke.py`、`LICENSE`

## 規格
1. `uv init --package`，套件名 `tbp`，Python 3.12，`src/` layout。
2. 執行相依：`httpx`、`pydantic>=2`、`pydantic-settings`、`pyarrow`、`duckdb`、`typer`、`fastapi`、`uvicorn[standard]`。
   開發相依：`pytest`、`pytest-asyncio`、`respx`、`ruff`、`mypy`。
3. `pyproject.toml` 設定：
   - `[project.scripts] tbp = "tbp.cli:app"`
   - ruff：line-length 100，啟用 `E,F,I,UP,B,SIM`
   - mypy：`strict = true`（第三方套件缺型別可以個別 ignore）
   - pytest：`asyncio_mode = "auto"`
4. `config.py`：`Settings(BaseSettings)`，`env_prefix="TBP_"`，欄位：
   - `base_url: str = "https://tcgbusfs.blob.core.windows.net/blobbus/"`
   - `data_dir: Path = Path("data")`
   - `poll_interval_s: int = 20`（validator：< 15 時拋錯）
   - `flush_interval_s: int = 300`
   - `http_timeout_s: float = 20`
   - `user_agent: str = "taipei-bus-pulse/0.1"`
   - `retention_days: int = 90`
   - 提供 `get_settings()`（lru_cache）。
5. `cli.py`：typer app，先放空的子指令 `collect`、`sync-static`、`compact`、`derive`、`report`、`serve`，執行時印出 "not implemented" 並 exit 1。
6. `.gitignore`：Python 常見項目 + `data/` + `.env`。
7. CI：push / PR 時跑 `uv sync --frozen`、ruff check、ruff format --check、mypy、pytest。
8. LICENSE：MIT。

## 驗收條件
- [ ] `uv sync` 成功
- [ ] `uv run tbp --help` 列出 6 個子指令
- [ ] `TBP_POLL_INTERVAL_S=10 uv run python -c "from tbp.config import Settings; Settings()"` 會拋出驗證錯誤
- [ ] `uv run pytest`、`ruff check`、`ruff format --check`、`mypy src` 全部通過
- [ ] CI workflow 語法正確

## 不要做
- 不要實作任何 feed 邏輯。
