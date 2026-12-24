clippy:
  cargo clippy -- -W clippy::nursery -W clippy::pedantic

build:
  wasm-pack build --release --target web
  rm pkg/README.md
  rm pkg/.gitignore
  node tools/example.mjs

example:
  node tools/example.mjs

test:
  open http://127.0.0.1:8080/index.html
  miniserve .
