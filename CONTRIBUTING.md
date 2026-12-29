# Contributing

Work through the milestones in order; v0.1 is the base for everything else.

1. Pick an issue and branch from `main`: `<type>/<issue#>-<short-name>`,
   e.g. `feature/12-options-page`.
2. Use [Conventional Commits](https://www.conventionalcommits.org).
3. Open a pull request with `Closes #<issue>`. CI must be green.

To add a feature, follow the [developer guide](docs/development.md).

## Definition of done

- Features are off by default, can be toggled without a restart, and clean up
  after themselves when switched off.
- New permissions are optional and requested when the feature is enabled.
- No network requests unless the issue asks for one and the user starts it.
- Page content is untrusted: never insert it with `innerHTML`.
- UI works by keyboard, with a screen reader, and in light and dark mode.
- Logic has tests. User-visible changes are in the CHANGELOG.

If an API turns out not to support what an issue asks for, write that in the
issue and close it or suggest a smaller version.
