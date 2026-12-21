APP   = $(notdir $(CURDIR))
TODAY = $(shell date +%d%m%y)

DEBIAN_VER := $(shell . /etc/os-release 2>/dev/null && echo $$VERSION_ID | cut -d. -f1)
ifeq ($(DEBIAN_VER),)
DEBIAN_VER := $(shell lsb_release -rs 2>/dev/null | cut -d. -f1)
endif
