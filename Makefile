# LWZ Cockpit: alle Befehle für Entwicklung und Prüfung. `make help` zeigt sie.
# Die CI (.github/workflows/ci.yml) ruft dieselben Ziele auf: Was hier besteht, besteht dort.
SHELL := /usr/bin/env bash
.DEFAULT_GOAL := help
NODE := node --disable-warning=ExperimentalWarning
# Läufe je Seite im Lighthouse-Budget; die CI nimmt 3
LH_RUNS ?= 1

.PHONY: help install hooks dev mock mock-foehn samples fixtures up down lint format fix typecheck precommit test coverage build site site-dev e2e lighthouse commitlint check release

help: ## Diese Übersicht
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "} {printf "  make %-12s %s\n", $$1, $$2}'

node_modules: package-lock.json
	npm ci --no-audit --no-fund
	@touch node_modules

install: node_modules ## Abhängigkeiten nach package-lock.json einrichten

hooks: ## Git-Hooks aus .githooks aktivieren
	git config core.hooksPath .githooks
	@echo "Hooks aktiv: commit-msg, pre-commit, pre-push"

dev: node_modules ## Dienst :8080 und Vite :5173 (ISG_URL=http://localhost:8099 für das nachgebaute ISG)
	@trap 'kill 0' EXIT; $(NODE) --watch server/main.ts & npx vite

mock: ## Nachgebautes ISG auf :8099
	$(NODE) server/testing/run-mock.ts

mock-foehn: ## Nachgebautes Föhn auf :8580 (SOURCE=foehn FOEHN_URL=http://localhost:8580 make dev)
	$(NODE) server/testing/run-mock-foehn.ts

samples: ## Seiten des echten ISG roh nach var/samples/ mitschneiden, nur lesend (ISG_URL=http://…)
	$(NODE) scripts/run-samples.ts

fixtures: ## Mitschnitte aus var/samples/ gekürzt nach server/testing/fixtures/isg/ (danach prüfen, dann einchecken)
	$(NODE) scripts/run-samples.ts trim

up: ## Container wie auf dem NAS, http://localhost:8180
	docker compose up --build -d

down: ## Container stoppen
	docker compose down

lint: node_modules ## oxlint
	npx oxlint .

format: node_modules ## oxfmt, nur prüfen
	npx oxfmt --check

fix: node_modules ## Formatieren und behebbare Lint-Befunde beheben
	npx oxfmt
	npx oxlint --fix .

typecheck: node_modules ## tsc für Dienst und Oberfläche
	npx tsc -p tsconfig.json
	npx tsc -p web/tsconfig.json

precommit: lint format typecheck ## Schnelle Checks vor jedem Commit

test: node_modules ## Vitest ohne Coverage
	npx vitest run --config vitest.server.config.ts
	npx vitest run

coverage: node_modules ## Vitest mit Coverage ≥ 90 %, Dienst und Oberfläche getrennt
	npx vitest run --config vitest.server.config.ts --coverage
	npx vitest run --coverage

build: node_modules ## Oberfläche nach dist/ bauen
	npx vite build

site: node_modules ## Homepage nach site-dist/ bauen, mit frischen Screenshots aus dem nachgebauten ISG
	npx vite build --outDir ../e2e/.build --emptyOutDir
	$(NODE) scripts/screenshots.ts
	npx vite build --config vite.site.config.ts

site-dev: node_modules ## Homepage im Vite-Dev-Server auf :5174 (Screenshots vorher einmal mit make site)
	npx vite --config vite.site.config.ts

e2e: node_modules ## Playwright (Desktop, Mobil, axe, Homepage) gegen den echten Dienst vor dem nachgebauten ISG
	$(MAKE) site
	npx playwright test

lighthouse: node_modules ## Lighthouse-Budget für App und Homepage, LH_RUNS=3 wie in der CI
	npx vite build --outDir ../e2e/.build --emptyOutDir
	npx lhci autorun --collect.numberOfRuns=$(LH_RUNS)
	$(MAKE) site
	npx lhci autorun --config=lighthouserc.site.json --collect.numberOfRuns=$(LH_RUNS)

commitlint: node_modules ## Commit-Nachrichten prüfen: MSG=<Datei> oder FROM=<sha> TO=<sha>
	@if [ -n "$(MSG)" ]; then npx commitlint --edit "$(MSG)"; \
	elif [ -n "$(FROM)" ] && [ -n "$(TO)" ]; then npx commitlint --from "$(FROM)" --to "$(TO)" --verbose; \
	else echo "Aufruf: make commitlint MSG=<Datei>  oder  make commitlint FROM=<sha> TO=<sha>"; exit 2; fi

# Merkt sich nach bestandenem Lauf den geprüften Stand (Tree-Hash), damit pre-push ihn nicht noch einmal prüft.
# Bei unsauberem Arbeitsbaum bleibt die Datei leer: Geprüft wurde dann nicht genau das, was im Commit steht.
check: precommit coverage build e2e lighthouse ## Alles, was die CI prüft
	@mkdir -p var && : > var/check-passed
	@if [ -z "$$(git status --porcelain)" ] && git rev-parse -q --verify 'HEAD^{tree}' > var/check-passed; then \
		echo "✓ make check bestanden, Stand gemerkt (var/check-passed)"; \
	else \
		echo "✓ make check bestanden. Arbeitsbaum nicht sauber: Der Stand wird nicht gemerkt, pre-push prüft noch einmal."; \
	fi

release: node_modules ## Release auf main vorbereiten: Version, Commit, make check, Tag. VERSION=x.y.z, gepusht wird von Hand
	@scripts/release.sh "$(VERSION)"
