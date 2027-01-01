# `mk/qucs.mk`

```Makefile
RA3XDH = https://download.opensuse.org/repositories/home:/ra3xdh/Debian_$(DEBIAN_VER)
RA3XDH_KEY = /etc/apt/keyrings/ra3xdh.$(DEBIAN_VER).gpg
RA3XDH_LIST = /etc/apt/sources.list.d/ra3xdh.$(DEBIAN_VER).list
```
Сервер обновлений Qucs будет установлен автоматически при `make install`:
```Makefile
RF += $(RA3XDH_KEY) $(RA3XDH_LIST)
```
```Makefile
$(RA3XDH_KEY):
	curl -fsSL $(RA3XDH)/Release.key | gpg --dearmor | sudo tee $(RA3XDH_KEY) > /dev/null
$(RA3XDH_LIST):
	echo 'deb [signed-by=$(RA3XDH_KEY)] $(RA3XDH)/ /' | sudo tee $(RA3XDH_LIST)
```
