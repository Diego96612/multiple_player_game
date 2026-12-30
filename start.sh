#!/usr/bin/env sh
# 派對主機一鍵啟動（macOS / Linux）
# 用法：./start.sh（會問要不要開外網）、./start.sh remote（直接開外網）、./start.sh lan（只用區網）
# 也可以用環境變數 PARTY_REMOTE=1（開）或 0（不開）
set -e
cd "$(dirname "$0")"
PORT="${PORT:-3000}"
METRICS_PORT="${TUNNEL_METRICS_PORT:-20241}"
TUNNEL_WAIT="${TUNNEL_WAIT:-40}"

# 關掉上一次的通道（沒開過也沒關係）
stop_tunnel() {
  docker compose --profile remote rm --stop --force tunnel >/dev/null 2>&1 || true
}

# 參數優先，其次環境變數，都沒有才問；約 10 秒沒按就照區網
choose_remote() {
  case "${1:-}" in
    remote|on|yes|1) echo yes; return ;;
    lan|off|no|0) echo no; return ;;
  esac
  case "${PARTY_REMOTE:-}" in
    1|yes|on|true) echo yes; return ;;
    0|no|off|false) echo no; return ;;
  esac
  ans=""
  if [ -t 0 ]; then
    printf '要讓手機用行動網路加入嗎？輸入 y 是、n 否（10 秒內沒回答就照區網，不開外網）：' >&2
    # read -t 在 bash、zsh 可以用；不支援的 sh 會直接當作「否」
    read -t 10 ans 2>/dev/null || ans=""
  fi
  case "$ans" in
    y|Y|yes) echo yes ;;
    *) echo no ;;
  esac
}

# 開通道並從 cloudflared 的 metrics（/quicktunnel）讀公開網址；拿不到就把原因寫在標準錯誤、回傳失敗
start_tunnel() {
  if ! out="$(docker compose --profile remote up -d tunnel 2>&1)"; then
    echo "通道程式啟動失敗，可能是沒有網路、下載不到 cloudflared 映像，或 Docker 沒打開（$(printf '%s' "$out" | tail -n 3 | tr '\n' ' ')）" >&2
    return 1
  fi
  echo "正在向 Cloudflare 要公開網址，最多等 ${TUNNEL_WAIT} 秒…" >&2
  answered=no
  i=0
  while [ "$i" -lt "$TUNNEL_WAIT" ]; do
    if body="$(curl -fsS --max-time 2 "http://127.0.0.1:${METRICS_PORT}/quicktunnel" 2>/dev/null)"; then
      answered=yes
      host="$(printf '%s' "$body" | sed -n 's/.*"hostname"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | tr 'A-Z' 'a-z')"
      if printf '%s' "$host" | grep -Eq '^[a-z0-9-]+\.trycloudflare\.com$'; then
        echo "https://$host"
        return 0
      fi
    fi
    sleep 1
    i=$((i + 1))
  done
  if [ "$answered" = yes ]; then
    echo "Cloudflare 在 ${TUNNEL_WAIT} 秒內沒有配給公開網址，可能是 Cloudflare 暫時不能用、或這個網路擋住了 Cloudflare" >&2
  else
    echo "通道程式在 ${TUNNEL_WAIT} 秒內沒有回應，可能是連接埠 ${METRICS_PORT} 被別的程式占用" >&2
  fi
  return 1
}

REMOTE_URL=""
if [ "$(choose_remote "${1:-}")" = yes ]; then
  echo "【提醒】遊戲會暫時有一個公開網址，拿到網址和房間代碼的人都能加入。"
  echo "        房間代碼會加長到 6 碼，錯太多次會被擋；玩完請執行 docker compose --profile remote down 關掉。"
  echo "        Cloudflare 的免帳號通道只供測試使用，不保證一直能用。"
  if REMOTE_URL="$(start_tunnel)"; then
    :
  else
    REMOTE_URL=""
    echo "拿不到外網網址，已自動改用區網：手機要連同一個 Wi-Fi。"
    stop_tunnel
  fi
else
  # 選否：確定上一次的通道已經關掉
  stop_tunnel
fi

IP="$(ipconfig getifaddr en0 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}')"
export PUBLIC_URL=""
if [ -n "$IP" ]; then
  export HOST_IP="$IP"
  export PUBLIC_URL="http://$IP:$PORT"
  echo "區網加入網址：$PUBLIC_URL"
fi
if [ -n "$REMOTE_URL" ]; then
  export REMOTE=1
  export PUBLIC_URL="$REMOTE_URL"
  echo "外網已開啟，手機加入網址：$REMOTE_URL（每次啟動都不同）"
else
  export REMOTE=""
fi
export PORT
docker compose up -d --build multiple-player-game
echo "主畫面：http://localhost:$PORT"
if [ -n "$REMOTE_URL" ]; then echo "外網開著，玩完請執行 docker compose --profile remote down，公開網址才會關掉"; fi
