clippy:
  cargo clippy -- -W clippy::nursery -W clippy::pedantic

build:
  wasm-pack build --release --target web
  rm pkg/README.md
  rm pkg/.gitignore
  node tools/example.mjs
  node tools/viewer.mjs

viewer:
  node tools/viewer.mjs

example:
  node tools/example.mjs

test:
  open http://127.0.0.1:8080/index.html
  miniserve .

# Check the tracked package and example without rewriting deployment files.
check-core:
  cargo fmt --check
  cargo clippy --locked --all-targets -- -D warnings
  cargo test --locked
  node --test tests/test_wasm.mjs tests/test_state.mjs
  node tools/example.mjs --check
  node tools/viewer.mjs --check

check: check-core
  node --test tests/test_web.cjs
