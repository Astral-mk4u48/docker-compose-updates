.PHONY: setup dev check test build clean

setup:
	npm ci

dev:
	npm run dev

check:
	npm run lint && npm run typecheck && npm test

test:
	npm test

build:
	npm run build

clean:
	rm -rf .next coverage
