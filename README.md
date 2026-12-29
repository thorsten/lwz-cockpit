# LWZ Cockpit

A web app of its own for the Stiebel Eltron LWZ 304 Trend with ISG plus. A small service in the home network reads the
Servicewelt pages of the ISG, keeps the history and serves the interface: the plant as a schematic with live values,
charts over up to 30 days, setpoints and operating mode, weekly programs as a week plan.

Not affiliated with Stiebel Eltron. The app has no login and belongs in the home network only. The interface is in
German.

Homepage with screenshots: https://thorsten.github.io/lwz-cockpit/

- Service: Node 26, TypeScript, no runtime dependencies, history in SQLite (`server/`)
- Interface: React 19, TypeScript, Tailwind CSS 4, Vite (`web/`), light and dark
- API contract for both sides: `shared/types.ts`

## Running it on the NAS

GitHub Actions builds the image and publishes it as `ghcr.io/thorsten/lwz-cockpit`. On the UGREEN NAS, create a project
in the Docker app, paste the content of [`compose.nas.yaml`](compose.nas.yaml), adjust `ISG_URL` and start it. The app
then runs at `http://<nas>:8180`.

If the repository is private, so is the image: either make the package public in the GitHub settings or log the NAS in
to `ghcr.io` once (token with `read:packages`).

| Variable           | Default                | Meaning                                                    |
| ------------------ | ---------------------- | ---------------------------------------------------------- |
| `ISG_URL`          | `http://192.168.2.147` | Address of the ISG                                         |
| `SOURCE`           | `isg`                  | `foehn`: read from Föhn instead of the ISG, then read-only |
| `FOEHN_URL`        | empty                  | Address of Föhn, e.g. `http://raspi:8580`                  |
| `POLL_SECONDS`     | `60`                   | Poll interval, at least 20                                 |
| `RAW_DAYS`         | `30`                   | After that, readings are compacted to 15-minute averages   |
| `READ_ONLY`        | `false`                | `true`: show only, write nothing                           |
| `ALLOWED_HOSTS`    | empty                  | Further names the app answers under (comma-separated)      |
| `PORT`, `DATA_DIR` | `8080`, `/data`        | Port inside the container, location of the database        |

The app only answers under names a foreign website cannot take over: IP addresses, `localhost`, names without a dot
(`nas`), `*.local` and `*.home.arpa`. If it is reachable under another name, for example behind a reverse proxy, that
name belongs in `ALLOWED_HOSTS`. This protects against DNS rebinding: without a login, a website that points its name
at the address of the app would otherwise count as the same origin and could write.

### Without an ISG: Föhn

If you have no ISG, [Föhn](https://github.com/thorsten/foehn) can read the heat pump through its service interface, and
the Cockpit can sit in front of it: `SOURCE=foehn` and `FOEHN_URL=http://<raspi>:8580`. The Cockpit then shows overview,
history, values, setpoints and weekly programs, but changes nothing. Föhn needs `read_only = true` (its default) and no
token for that. The mapping of the values has not been checked on a real plant yet, see
[`docs/DECISIONS.md`](docs/DECISIONS.md).

## Developing locally

```
make hooks          # enable the Git hooks: commitlint, quick checks before a commit, make check before a push
make mock           # mock ISG on :8099, so nothing touches the real heating
ISG_URL=http://localhost:8099 make dev   # service :8080 and Vite :5173
make mock-foehn     # mock Föhn on :8580
SOURCE=foehn FOEHN_URL=http://localhost:8580 make dev
make up             # container as on the NAS, http://localhost:8180
make site           # homepage with fresh screenshots to site-dist/, make site-dev to look at it
```

Check like the CI does: `make check` (oxlint, oxfmt, `tsc`, Vitest with coverage ≥ 90 % for service and interface, Vite
build, Playwright, Lighthouse budget). After a passed run on a clean working tree, `make check` remembers that state;
`git push` then does not check exactly that state a second time. Within `make check`, Lighthouse runs once per page
(`LH_RUNS=3 make check` for three runs as in the CI).
Individually: `make e2e` (Playwright, desktop and mobile, with axe) and `make lighthouse`. Both build the interface to
`e2e/.build` and start the real service in front of a mock ISG (`e2e/server.ts`).
Commit messages: `make commitlint MSG=<file>` or `make commitlint FROM=<sha> TO=<sha>`.

## How the app talks to the ISG

The ISG has no API. The app reads the same HTML pages as the browser (`?s=0`, `?s=1,0`, `?s=1,1`, `?s=2,0`, `?s=2,3`,
one after the other, once per poll) and writes through the same `save.php` as the Servicewelt. Only the parameters in
`WRITABLE` in `server/isg.ts` and the switching pairs of the weekly programs can be written; `Isg.save()` refuses
everything else, and in read-only mode it does not write at all. Before each write, the service checks the value
against the limits the ISG names.

| Request                                  | Purpose                                                              |
| ---------------------------------------- | -------------------------------------------------------------------- |
| `GET /api/state`                         | Current state: readings, active states, operating mode, fault list   |
| `GET /api/history?keys=&from=&to=`       | Time series; `GET /api/daily?days=` daily values of the counters     |
| `GET /api/settings`, `GET /api/programs` | Setpoints and weekly programs from memory, `?fresh` reads them again |
| `POST /api/settings`                     | Write setpoints: `{ "changes": [{ "id": "val5", "value": 21 }] }`    |
| `PUT /api/mode`                          | Write the operating mode: `{ "value": 11 }`                          |
| `PUT /api/programs/<name>`               | Write a weekly program: `{ "days": [{ "ranges": [[24, 88]] }] }`     |

Developed against ISG plus v12.1.2 with a 304 trend controller. What has not been tried on the real plant yet is listed
in [docs/DECISIONS.md](docs/DECISIONS.md).

## Releasing

A version is a tag `vX.Y.Z` on `main`. From that tag, GitHub Actions builds the image
`ghcr.io/thorsten/lwz-cockpit:X.Y.Z` (and `X.Y`) and creates a GitHub release whose text is the section of that version
in [`CHANGELOG.md`](CHANGELOG.md).

1. Be on `main` with everything merged. Write the section `## [X.Y.Z] – YYYY-MM-DD` in `CHANGELOG.md` (it may stay
   uncommitted; it goes into the release commit).
2. `make release VERSION=X.Y.Z` sets the version in `package.json`, creates the commit `chore: release vX.Y.Z`, runs
   `make check` over exactly that state and only then sets the tag. If anything fails, there is no tag.
3. `git push origin main vX.Y.Z`. Only this step publishes, and it cannot be taken back.

On the NAS, `compose.nas.yaml` pulls `latest`, the state of `main`. To run a fixed version, put
`ghcr.io/thorsten/lwz-cockpit:X.Y.Z` there.

## Documentation

The project documentation is in German.

- [CLAUDE.md](CLAUDE.md): rules for humans and agents
- [docs/DECISIONS.md](docs/DECISIONS.md): decisions taken and open points
- [CHANGELOG.md](CHANGELOG.md): what changed per version

## License

[MIT](LICENSE)
