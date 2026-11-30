#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
INVOKE_DIR="$PWD"
DATA_DIR="$SCRIPT_DIR"
ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"

PUSH=1
DRY_RUN=0
FILE=""

usage() {
  cat <<'EOF'
Uso:
  data/diary-register.sh <arquivo.json> [opções]

Aceita apenas arquivos no padrão:
  diary-<mês>-<ano>.json
  mês = jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec
  ano = 4 dígitos (ex.: 2026)

Exemplos:
  data/diary-register.sh diary-nov-2026.json
  data/diary-register.sh ~/Downloads/diary-nov-2026.json
  data/diary-register.sh diary-nov-2026.json --no-push
  data/diary-register.sh diary-nov-2026.json --dry-run

Sem argumento de arquivo, procura o diary-*.json mais recente
no diretório atual e em ~/Downloads.

O script:
  1. valida e normaliza o JSON;
  2. mescla com o data/state.json já publicado (para não perder
     registros feitos em outro dispositivo);
  3. grava data/<arquivo>.json, data/state.json e data/state.js;
  4. faz git pull --rebase, commit do front e dos dados, e push.

O data/state.js carrega junto com o site (carimbo permanente)
e o data/state.json é usado para atualizar a versão mais nova.
Também entram no commit as mudanças de index.html, js/, styles.css,
assets/, favicon.png e do próprio script.

Opções:
  -n, --no-push   Grava e commita, mas não envia ao GitHub.
      --dry-run   Valida e mostra o que seria feito, sem alterar nada.
  -h, --help      Mostra esta ajuda.
EOF
}

die() { echo "erro: $*" >&2; exit 1; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help) usage; exit 0 ;;
    -n|--no-push) PUSH=0; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    --) shift; break ;;
    -*) echo "opção desconhecida: $1" >&2; usage >&2; exit 2 ;;
    *) [[ -z "$FILE" ]] && FILE="$1" || die "informe apenas um arquivo"; shift ;;
  esac
done

if [[ -z "$FILE" ]]; then
  shopt -s nullglob
  candidates=()
  for dir in "$INVOKE_DIR" "$HOME/Downloads"; do
    for f in "$dir"/diary-*.json; do candidates+=("$f"); done
  done
  shopt -u nullglob
  [[ ${#candidates[@]} -gt 0 ]] || die "nenhum arquivo diary-*.json encontrado; informe o caminho."
  FILE="$(ls -1t "${candidates[@]}" | head -n 1)"
  echo "arquivo mais recente encontrado: $FILE"
fi

[[ -f "$FILE" ]] || die "arquivo não encontrado: $FILE"
FILE="$(realpath -- "$FILE")"
BASE="$(basename -- "$FILE")"

if [[ ! "$BASE" =~ ^diary-(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)-[0-9]{4}\.json$ ]]; then
  die "nome inválido: '$BASE'. Use o padrão diary-<mês>-<ano>.json (ex.: diary-nov-2026.json)."
fi

git -C "$ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1 \
  || die "'$ROOT' não é um repositório Git."

DEST="$DATA_DIR/$BASE"
LATEST="$DATA_DIR/state.json"
PUBLISHED="$DATA_DIR/state.js"
DEST_REL="data/$BASE"
LATEST_REL="data/state.json"
PUBLISHED_REL="data/state.js"
SCRIPT_REL="data/$(basename -- "${BASH_SOURCE[0]}")"
BRANCH="$(git -C "$ROOT" branch --show-current)"

echo "arquivo:  $FILE"
echo "destino:  $DEST_REL"
echo "último:   $LATEST_REL"
echo "carimbo:  $PUBLISHED_REL"
echo "branch:   $BRANCH"

if [[ $DRY_RUN -eq 0 ]]; then
  if git -C "$ROOT" rev-parse --abbrev-ref --symbolic-full-name '@{u}' >/dev/null 2>&1; then
    echo "sincronizando com o remoto (git pull --rebase)..."
    git -C "$ROOT" pull --rebase --autostash
  else
    echo "sem upstream configurado; seguindo sem pull."
  fi
fi

TMP_JSON="$(mktemp)"
TMP_JS="$(mktemp)"
trap 'rm -f "$TMP_JSON" "$TMP_JS"' EXIT

python3 - "$FILE" "$LATEST" "$TMP_JSON" "$TMP_JS" <<'PY'
import datetime
import json
import sys

src, state_path, dst, dst_js = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]

try:
    with open(src, encoding="utf-8") as fh:
        payload = json.load(fh)
except Exception as exc:
    sys.stderr.write(f"JSON inválido: {exc}\n")
    sys.exit(1)

if not isinstance(payload, dict):
    sys.stderr.write("JSON inválido: o topo do arquivo deve ser um objeto.\n")
    sys.exit(1)

base = payload.get("data", payload)
if not isinstance(base, dict):
    sys.stderr.write("JSON inválido: campo 'data' deve ser um objeto.\n")
    sys.exit(1)

for key in ("shoes", "workouts", "officialRaces"):
    if not isinstance(base.get(key), list):
        sys.stderr.write(f"Estrutura inválida: falta a lista '{key}'.\n")
        sys.exit(1)

remote = None
try:
    with open(state_path, encoding="utf-8") as fh:
        loaded = json.load(fh)
    if isinstance(loaded, dict):
        remote = loaded
except FileNotFoundError:
    remote = None
except Exception:
    remote = None

def parse_time(value):
    if not value:
        return None
    try:
        parsed = datetime.datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except Exception:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=datetime.timezone.utc)
    return parsed

input_at = parse_time(payload.get("exportedAt"))
remote_at = parse_time(remote.get("exportedAt")) if remote else None
if input_at is None:
    authoritative = remote_at is None
else:
    authoritative = remote_at is None or input_at >= remote_at

if not authoritative:
    extra = remote.get("data", remote) if isinstance(remote, dict) else {}
    if not isinstance(extra, dict):
        extra = {}

    def merge(target, source, key):
        seen = set()
        for item in target:
            if isinstance(item, dict) and item.get(key) is not None:
                seen.add(str(item.get(key)))
        for item in source if isinstance(source, list) else []:
            if isinstance(item, dict) and item.get(key) is not None:
                value = str(item.get(key))
                if value not in seen:
                    target.append(item)
                    seen.add(value)

    merge(base.setdefault("shoes", []), extra.get("shoes"), "id")
    merge(base.setdefault("workouts", []), extra.get("workouts"), "id")
    merge(base.setdefault("officialRaces", []), extra.get("officialRaces"), "id")
    merge(base.setdefault("weights", []), extra.get("weights"), "date")

times = [value for value in (input_at, remote_at) if value is not None]
if times:
    exported_at = max(times).isoformat().replace("+00:00", "Z")
else:
    exported_at = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")

out = {
    "version": payload.get("version", 1),
    "exportedAt": exported_at,
    "data": base,
}

with open(dst, "w", encoding="utf-8") as fh:
    json.dump(out, fh, ensure_ascii=False, indent=2, sort_keys=True)
    fh.write("\n")

with open(dst_js, "w", encoding="utf-8") as fh:
    fh.write("window.RUN_PUBLISHED = ")
    json.dump(out, fh, ensure_ascii=False, indent=2, sort_keys=True)
    fh.write(";\n")

print(
    "modo: %s; dados: %d tênis, %d treinos, %d provas, %d pesagens"
    % (
        "substituir" if authoritative else "mesclar",
        len(base.get("shoes", [])),
        len(base.get("workouts", [])),
        len(base.get("officialRaces", [])),
        len(base.get("weights", [])),
    )
)
PY

if [[ $DRY_RUN -eq 1 ]]; then
  echo "dry-run: nada foi gravado, commitado ou enviado."
  exit 0
fi

install -m 0644 "$TMP_JSON" "$DEST"
install -m 0644 "$TMP_JSON" "$LATEST"
install -m 0644 "$TMP_JS" "$PUBLISHED"

commit_group() {
  local message="$1"
  shift
  git -C "$ROOT" add -- "$@"
  if git -C "$ROOT" diff --cached --quiet -- "$@"; then
    return 1
  fi
  git -C "$ROOT" commit -m "$message" -- "$@"
  return 0
}

COMMITTED=0

code_paths=()
for path in index.html js styles.css assets favicon.png .gitignore; do
  [[ -e "$ROOT/$path" ]] && code_paths+=("$path")
done
if [[ ${#code_paths[@]} -gt 0 ]] && commit_group "chore: publica front atualizado" "${code_paths[@]}"; then
  echo "commit do front criado."
  COMMITTED=1
fi

data_paths=("$DEST_REL" "$LATEST_REL" "$PUBLISHED_REL")
[[ -f "$ROOT/$SCRIPT_REL" ]] && data_paths+=("$SCRIPT_REL")
if commit_group "chore(data): publica ${BASE%.json}" "${data_paths[@]}"; then
  echo "commit dos dados criado."
  COMMITTED=1
fi

if [[ $COMMITTED -eq 0 ]]; then
  echo "nada para commitar."
  exit 0
fi

if [[ $PUSH -eq 1 ]]; then
  echo "enviando para o GitHub..."
  git -C "$ROOT" push origin HEAD
  echo "push concluído."
else
  echo "push ignorado (--no-push)."
fi

remote_url="$(git -C "$ROOT" remote get-url origin 2>/dev/null || true)"
if [[ "$remote_url" =~ github\.com[:/]([^/]+)/(.+)$ ]]; then
  user="${BASH_REMATCH[1]}"
  repo="${BASH_REMATCH[2]%.git}"
  echo "site: https://${user}.github.io/${repo}/"
fi
