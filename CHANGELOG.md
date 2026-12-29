# Changelog

What changes for whoever runs the app, newest version first. Versions follow [SemVer](https://semver.org/); before
1.0.0 a minor version may break things too, and this file says so. Every version is a tag `vX.Y.Z`, an image
`ghcr.io/thorsten/lwz-cockpit:X.Y.Z` and a GitHub release with the section from here. Procedure: `make release`
(see the README).

## [0.2.0] – 2026-12-29

### Fixed

- Daily values and the performance factor in the history were far too small. The LWZ resets its daily counters by its
  own clock, not at the service's midnight; only the remainder after the reset was shown. The reading before the reset
  counts now. Earlier days are backfilled from the raw data on first start.
- When Föhn reports −60 °C, the sensor counts as not connected and the app shows “–”.

### Added

- The header names the source of the data (ISG or Föhn).
- Project homepage on GitHub Pages, with legal notice and privacy policy.
- `make samples ISG_URL=http://…` captures the ISG's pages read-only into `var/samples/`, as a basis for real
  fixtures.

### Changed

- **Database schema 2.** The database is migrated on start. An image 0.1.0 no longer starts with it afterwards: back up
  `lwz.sqlite` before updating if the way back should stay open.
- The comments in `compose.yaml` and `compose.nas.yaml` are in English.

## [0.1.0] – 2026-12-28

First version.

### Added

- Overview as a plant schematic, history with daily values and performance factor, all values with states and the
  fault list.
- Control: operating mode and setpoints for heating, hot water and ventilation, with confirmation and checked against
  the limits of the ISG. Time programs with up to three windows per day. `READ_ONLY=true` only displays.
- Source ISG plus (Servicewelt, tested against v12.1.2) for the LWZ 304 Trend.
- Second source [Föhn](https://github.com/thorsten/foehn) for plants without an ISG: `SOURCE=foehn` and `FOEHN_URL`.
  With Föhn the app shows everything but changes nothing.
- Docker image for amd64 and arm64, running on the NAS with `compose.nas.yaml`.

### Known

- Writing to the ISG and the mapping of the Föhn values have not been tried on any plant, see
  [`docs/DECISIONS.md`](docs/DECISIONS.md).
