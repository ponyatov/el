.PHONY: ai tmp/$(APP).ai.md
ai: tmp/$(APP).ai.md
tmp/$(APP).ai.md:
	find doc -type f -regex .+.md -exec cat {} > $@ \;
	cat README.md doc/ai.md >> $@

GZ += tmp/sourcecraft-code-assist.vsix
.PHONY: sc
sc: tmp/sourcecraft-code-assist.vsix
	code --install-extension $<
tmp/sourcecraft-code-assist.vsix:
	$(CURL) $@ https://storage.yandexcloud.net/sourcecraft-code-assistant/plugins/vscode/stable/sourcecraft-code-assist.vsix
