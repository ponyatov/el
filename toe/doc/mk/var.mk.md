# `mk/var.mk`

```Makefile
# имя приложения определяется по каталогу проекта r`[a-zA-Z0-9_][a-zA-Z_]*`
APP    = $(notdir $(CURDIR))
```
```Makefile
# маркировка архивов и сборок: ветка и хэш, дата
BRANCH = $(shell git rev-parse --abbrev-ref HEAD)
REL    = $(shell git rev-parse --short=4    HEAD)
TODAY  = $(shell date +%d%m%y)
```
```Makefile
# Определение версии Debian: приоритет у lsb_release
# запасной вариант — /etc/debian_version (в нём может быть полная версия вида 12.15,
# поэтому берём только мажорную часть)
DEBIAN_VER := $(shell lsb_release -rs 2>/dev/null || \
	          sed 's/\..*//' /etc/debian_version 2>/dev/null)
```
