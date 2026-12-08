# MultiToolMod

<img width="1008" height="602" alt="image" src="https://github.com/user-attachments/assets/5f12afb3-b9ce-4c28-b0cb-70ee333f3804" />



Модульный zero-touch мод-загрузчик для **MultiTool** (`@gigatool/desktop`), вдохновлённый архитектурой Vencord и Spicetify.
Оригинальный `app/resources/app.asar` остаётся **полностью нетронутым** — внедрение происходит через 2-файловый загрузчик в `app/resources/app/`. Начиная с MultiTool `1.0.20261204` в `MultiTool.exe` включены Electron-фьюзы `OnlyLoadAppFromAsar` и `EnableEmbeddedAsarIntegrityValidation`, поэтому `cli/manage.mjs install` автоматически сохраняет бэкап оригинального подписанного бинарника в `MultiTool.exe.orig` и переключает эти 2 фьюза в `0` (а `uninstall` полностью восстанавливает оригинал).

## Структура репозитория

```text
D:\disrupt\multitool\
├── app\                      # Оригинальный MultiTool (app.asar не изменяется)
│   └── resources\app\        # Установленный стаб (package.json, loader.mjs, mod-meta.json)
└── mod-src\                  # Исходники мода
    ├── cli\manage.mjs        # CLI: install / uninstall / status
    ├── stub\loader.mjs       # Загрузчик-обёртка (выполняется до app.asar)
    ├── main\                 # Main-процесс мода (конфиг, хуки protocol/preload/ipc, плагины)
    ├── preload\index.cjs     # Мост window.multitoolMod (contextBridge)
    └── renderer\             # UI-плагины, стили и страница «Настройки мода»
```

## Установка и управление

Из папки `mod-src`:

```powershell
# Установить (или переустановить после обновления MultiTool)
node .\cli\manage.mjs install

# Проверить статус и синхронизацию версий с app.asar
node .\cli\manage.mjs status

# Удалить стаб (вернуть полностью стоковый MultiTool)
node .\cli\manage.mjs uninstall
```

Если MultiTool находится в другой папке, передайте `--app <путь>`.

## Первый плагин: управление телеметрией (`telemetry-control`)

- **Отключена по умолчанию** на всех уровнях:
  1. До импорта `app.asar` выставляются `MULTITOOL_ANALYTICS_DISABLED=1`, `GIGATOOL_ANALYTICS_DISABLED=1`, `GIGATOOL_TELEMETRY_RECEIPTS=0`.
  2. Перехват IPC `analytics-track` и `memento-request` (`init_analytics`, `start_analytics_session`, `track_*`, `is_analytics_enabled`, `analytics.json`).
  3. Сетевой фильтр поверх `globalThis.fetch` для `stats.gigatool.app/events`, `*/telemetry/v1`, `stats.multitool.works/p/memento/events` и заголовка `x-gigatool-telemetry`.
- В **Настройки → Настройки мода → Приватность и телеметрия** есть общий переключатель, раскрываемая детализация по 5 каналам, счётчик заблокированных событий и кнопка очистки локальной очереди `opencode.analytics-queue`.
- Конфиг хранится в `%APPDATA%\ai.gigatool.desktop\multitool-mod.json`.

## Второй плагин: контроль обновлений (`update-control`)

- **По умолчанию блокирует штатные автообновления и принудительный выход** (`minSupportedVersion` / `runForcedUpdate` / `app.exit(1)`), перехватывая синглтон `electron-updater` и IPC-каналы `check-update`, `run-updater`, `install-update`.
- Выполняет лёгкую read-only проверку `latest.yml` + `https://multitool.works/release-notes.json` (без фоновой загрузки 280 МБ установщика).
- При выходе новой версии показывает неинвазивное уведомление в правом нижнем углу (с явной красной пометкой, если сервер форсирует обновление), предпросмотром чейнджлога и кнопкой **«Игнорировать vX»**.
- В **Настройки → Настройки мода → Статус → Обновления приложения** можно посмотреть полный чейнджлог, снять/поставить игнор, проверить фид вручную и запустить установку обновления вручную с прогресс-баром загрузки.
- Для тестовой проверки UI принудительного обновления можно запустить `MultiTool.exe` с переменной окружения:
  ```powershell
  $env:MULTITOOL_MOD_TEST_UPDATE_JSON='{"version":"1.0.20991231","minSupportedVersion":"1.0.20990101","releaseDate":"2099-12-31T10:00:00Z","size":283392304,"path":"multitool-desktop-win-x64.exe","releaseNotes":"Тестовый чейнджлог из latest.yml"}'
  ```

## Как добавить новый плагин

1. **Main-логика**: создайте файл в `mod-src/main/plugins/<name>.mjs` с методом `setup({ config, protocol, ipc })` и зарегистрируйте в `mod-src/main/index.mjs`.
   - `protocol.addChunkPatch({ id, match, transform })` — патч любого JS-чанка фронтенда на лету в памяти.
   - `ipc.interceptOn` / `ipc.interceptHandle` / `ipc.handleMod` — перехват или добавление IPC-каналов.
2. **UI-секция в Настройках**: создайте модуль в `mod-src/renderer/plugins/<name>.js` и зарегистрируйте его в `mod-src/renderer/bootstrap.js` через `registerSettingsSection(...)`.
3. **Стили**: добавляйте правила в `mod-src/renderer/mod.css` (изменения подхватываются по `F5` без перезапуска приложения!).
