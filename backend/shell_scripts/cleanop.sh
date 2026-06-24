#!/usr/bin/env bash
set -euo pipefail

check_os() {
  case "$(uname -s)" in
    Darwin)
      echo "macOS"
      ;;
    Linux)
      if grep -qi microsoft /proc/version 2>/dev/null; then
        echo "Windows (WSL)"
      elif command -v lsb_release >/dev/null 2>&1; then
        lsb_release -si
      elif [ -f /etc/os-release ]; then
        . /etc/os-release
        echo "${ID:-Linux}"
      else
        echo "Linux"
      fi
      ;;
    MINGW*|MSYS*|CYGWIN*)
      echo "Windows"
      ;;
    *)
      echo "Unknown"
      ;;
  esac
}

get_python_version() {
  for cmd in python3 python; do
    if command -v "$cmd" >/dev/null 2>&1; then
      "$cmd" --version 2>&1
      return 0
    fi
  done

  echo "Python not found"
}

echo "Current Operating System: $(check_os)"
echo "Current Python Version: $(get_python_version)"
