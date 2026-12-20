.PHONY: install update ref gz
install: ref gz qucs tina
	$(MAKE) update
update:
	sudo apt update
	sudo apt install -uy `cat apt.Debian`
ref: $(RF)
gz:  $(GZ)

DEBIAN_VER := $(shell . /etc/os-release 2>/dev/null && echo $$VERSION_ID | cut -d. -f1)
ifeq ($(DEBIAN_VER),)
DEBIAN_VER := $(shell lsb_release -rs 2>/dev/null | cut -d. -f1)
endif
RA3XDH      = https://download.opensuse.org/repositories/home:/ra3xdh/Debian_$(DEBIAN_VER)
RA3XDH_KEY  = /etc/apt/keyrings/ra3xdh.$(DEBIAN_VER).gpg
RA3XDH_LIST = /etc/apt/sources.list.d/ra3xdh.$(DEBIAN_VER).list

.PHONY: qucs
qucs:
	sudo rm -f /etc/apt/trusted.gpg.d/ra3xdh*.gpg /etc/apt/sources.list.d/ra3xdh*.list
	sudo install -d -m 0755 /etc/apt/keyrings
	curl -fsSL $(RA3XDH)/Release.key | gpg --dearmor | sudo tee $(RA3XDH_KEY) > /dev/null
	echo 'deb [signed-by=$(RA3XDH_KEY)] $(RA3XDH)/ /' | sudo tee $(RA3XDH_LIST)
	sudo apt update && \
	sudo apt install -uy qucs-s octave ngspice
	sudo mv /usr/share/qucs-s /usr/share/qucs-z
	sudo ln -fs ~/el/qucs/lib /usr/share/qucs-s
	mkdir -p ~/.config/qucs ; ln -fs ~/el/qucs/qucs_s.conf ~/.config/qucs/qucs_s.conf

.PHONY: wine
wine: $(HOME)/.wine/system.reg
$(HOME)/.wine/system.reg:
	winecfg /v win7

.PHONY: tina
tina: $(TMP)/tina_setup/setup wine
	cd $(dir $<) ; ./setup ; git add tina/settings
$(TMP)/tina_setup/setup: tmp/$(TINA_GZ)
	cd $(dir $@).. ; tar zx < $(CWD)/$<
