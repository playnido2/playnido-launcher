#!/usr/bin/env bash
# Playnido para Proton. Solo afecta al proceso de este juego.
set -u
profile="${XDG_CONFIG_HOME:-$HOME/.config}/playnido/fps"
valid() { [[ $1 =~ ^[0-9]{2,3}$ ]] && (( 10#$1 >= 20 && 10#$1 <= 500 )); }
if [[ ${1:-} == --set ]]; then
  if [[ $# != 3 ]] || ! valid "$2" || ! valid "$3"; then
    echo 'Uso: bash playnido-steamos.sh --set FPS_BATERIA FPS_CORRIENTE' >&2
    exit 2
  fi
  umask 077
  mkdir -p -- "${profile%/*}" || exit 1
  printf '%d %d\n' "$((10#$2))" "$((10#$3))" > "$profile" || exit 1
  echo "Playnido · batería $2 FPS · corriente $3 FPS"
  exit 0
fi
battery=30
ac=60
if [[ -r $profile ]]; then
  read -r a b extra < "$profile" || :
  if valid "${a:-}" && valid "${b:-}" && [[ -z ${extra:-} ]]; then battery=$a; ac=$b; fi
fi
if [[ $# == 0 ]]; then
  if command -v zenity >/dev/null && [[ -n ${DISPLAY:-}${WAYLAND_DISPLAY:-} ]]; then
    entry=$(zenity --forms --title="Playnido · FPS objetivo" --text="Actual · batería $battery FPS · corriente $ac FPS" --add-entry='FPS con batería' --add-entry='FPS enchufada' --separator=' ') || exit 0
    read -r a b <<< "$entry"
    if ! valid "${a:-}" || ! valid "${b:-}"; then zenity --error --text="Elige valores de 20 a 500 FPS."; exit 2; fi
    exec bash "$0" --set "$a" "$b"
  fi
  echo "Playnido · batería $battery FPS · corriente $ac FPS"
  echo 'Ajustes: bash playnido-steamos.sh --set 30 60'
  exit 0
fi
power="${PLAYNIDO_POWER:-auto}"
if [[ $power == auto ]]; then
  power=ac
  for supply in /sys/class/power_supply/*; do
    [[ -r $supply/type && -r $supply/status ]] || continue
    if [[ $(<"$supply/type") == Battery && $(<"$supply/status") == Discharging ]]; then power=battery; break; fi
  done
fi
fps=$ac
[[ $power == battery ]] && fps=$battery
if valid "${PLAYNIDO_FPS:-}"; then fps=$PLAYNIDO_FPS; fi
fps=$((10#$fps))
export VKD3D_FRAME_RATE=$fps
export DXVK_FRAME_RATE=$fps
export DXVK_CONFIG="${DXVK_CONFIG:+$DXVK_CONFIG; }dxgi.maxFrameRate = $fps; d3d9.maxFrameRate = $fps; dxvk.maxFrameRate = $fps"
echo "Playnido · $power · $fps FPS" >&2
exec "$@"
