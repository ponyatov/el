.PHONY: install update
install: /etc/apt/sources.list.d/qucs.ra3xdh.list /etc/apt/trusted.gpg.d/ra3xdh.gpg
	$(MAKE) update
update:
	sudo apt update
	sudo apt install -uy `cat apt.Debian`

/etc/apt/sources.list.d/qucs.ra3xdh.list:
	echo 'deb http://download.opensuse.org/repositories/home:/ra3xdh/Debian_13/ /' | sudo tee $@
/etc/apt/trusted.gpg.d/ra3xdh.gpg:
	curl -fsSL https://download.opensuse.org/repositories/home:ra3xdh/Debian_12/Release.key | gpg --dearmor | sudo tee $@ > /dev/null
