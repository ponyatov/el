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

RF += ref/qucs/README.md
ref/qucs/README.md:
# cd tmp
# git clone --depth=1 -o gh git@github.com:ponyatov/qucs_s.git
# cd qucs_s
# git checkout -b 26.2.0
# git branch `whoami`
# git push -uv gh `whoami`
# $(GITREF) -b $(QUCS_VER) https://github.com/ra3xdh/qucs_s.git $(dir $@)
# git submodule add -f --depth 1 -b 26.2.0 https://github.com/ra3xdh/qucs_s.git ref/qucs
# cd ref/qucs ; git checkout -b 26.2.0 ; cd ../..
# git submodule sync --recursive
	git submodule update --init --remote --depth=1

# все RF-расширения выключены:
# git -C $(dir $@) submodule update --init --recursive

/usr/bin/g++:
	sudo apt update && sudo apt install -uy `cat dev.Debian`

QUCS_SRC    = $(REF)/qucs
QUCS_BUILD  = $(TMP)/qucs
QUCS_PREFIX = $(CWD)

QUCS_CFG += -DCMAKE_INSTALL_PREFIX=$(QUCS_PREFIX)
QUCS_CFG += -DWITH_RF_EXTENSIONS=OFF
QUCS_CFG += -DWITH_QUCS_TOOLS=OFF
QUCS_CFG += -DWITH_TRANSLATIONS=OFF
QUCS_CFG += -DWITH_EXAMPLES=OFF
QUCS_CFG += -DWITH_GOST=ON

.PHONY: tune

$(QUCS_BUILD)/Makefile: ref/qucs/README.md /usr/bin/g++
	cmake -S $(QUCS_SRC) -B $(QUCS_BUILD) $(QUCS_CFG)

qucs/CMakeLists.txt: ref/qucs/CMakeLists.txt
	cp $< $@

tune: $(QUCS_BUILD)/Makefile qucs/CMakeLists.txt
	cmake -S $(QUCS_SRC) -B $(QUCS_BUILD) $(QUCS_CFG)
	cmake --build   $(QUCS_BUILD)
	cmake --install $(QUCS_BUILD)
