.PHONY: install update ref gz qucs
install: ref gz qucs
	$(MAKE) update
update:
	sudo apt update
	sudo apt install -uy `cat apt.Debian`
ref: $(RF)
gz:  $(GZ)

qucs: \
	/etc/apt/sources.list.d/ra3xdh.list \
	/etc/apt/trusted.gpg.d/ra3xdh.gpg
	sudo apt update && \
	sudo apt install -uy qucs-s ngspice
/etc/apt/sources.list.d/ra3xdh.list:
	echo 'deb http://download.opensuse.org/repositories/home:/ra3xdh/Debian_13/ /' | sudo tee $@
/etc/apt/trusted.gpg.d/ra3xdh.gpg:
	curl -fsSL https://download.opensuse.org/repositories/home:ra3xdh/Debian_13/Release.key | gpg --dearmor | sudo tee $@ > /dev/null
