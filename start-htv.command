#!/bin/bash
# Запуск сервера Bunny Harness Manager (идемпотентно: уже загружен — не трогает)
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.cherenkov.htv.plist 2>/dev/null
# если служба загружена, но не крутится — поднять
launchctl kickstart gui/$(id -u)/com.cherenkov.htv 2>/dev/null
exit 0
