build:
    pnpm build

test:
    pnpm test

typecheck:
    pnpm typecheck

# Gate before any publish — vitest 4 needs Node >= 20.12 (nvm use 22).
verify: typecheck test

patch: verify build
    npm version patch --no-git-tag-version

minor: verify build
    npm version minor --no-git-tag-version

publish: verify build
    pnpm publish --access public --no-git-checks

release-patch:
    just patch
    just publish

release-minor:
    just minor
    just publish
