.PHONY: install update ref gz
install: ref gz ref python qucs
	$(MAKE) update
update:
	sudo apt update
	sudo apt install -uy `cat apt.Debian`
ref: $(RF)
gz:  $(GZ)
