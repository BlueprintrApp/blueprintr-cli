# Security policy

## Supported version

Security fixes go into a new version of `@blueprintr/cli` on npm. Older versions do not receive fixes.

## Reporting a vulnerability

Do not report vulnerabilities in public issues or pull requests. Use GitHub's private vulnerability reporting for this repository. If that is unavailable, contact the maintainers privately through GitHub. Include:

- the version (`blueprintr --version`), your system and the package manager;
- the command and the project files that show it;
- what someone could do with it.

Test only in projects you own. Do not send real tokens or other people's data.

A problem in how names, versions or commands are built usually belongs in [blueprintr-core](https://github.com/BlueprintrApp/blueprintr-core), which the website and the command line share.

## Secrets

- No npm token is stored in this repository or its workflows; do not add one. The `Release` workflow uses npm's trusted publishing instead.
- Remove tokens, private registry addresses and private package names from any output you attach.
