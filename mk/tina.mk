.PHONY: wine
wine: $(HOME)/.wine/system.reg
$(HOME)/.wine/system.reg:
	winecfg /v win7

.PHONY: tina
tina: $(TMP)/tina_setup/setup wine
	cd $(dir $<) ; ./setup ; git add tina/settings
$(TMP)/tina_setup/setup: tmp/$(TINA_GZ)
	cd $(dir $@).. ; tar zx < $(CWD)/$<
