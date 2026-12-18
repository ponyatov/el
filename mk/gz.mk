TINA_GZ  = Tina$(TINA_VER)ZhZh.trafrdehuJaptRues.tar.gz
TINA_URL = https://demo.designsoft.biz/tina/$(TINA_GZ)
TINA_PDF = TINA_installation_guide_for_Linux.pdf
TINA_DOC = https://demo.designsoft.biz/tina/$(subst _,%20,$(TINA_PDF))
GZ += tmp/$(TINA_GZ)
RF += doc/tina/$(TINA_PDF)

tmp/$(TINA_GZ):
	$(CURL) $@ $(TINA_URL)

tina_doc: doc/tina/$(TINA_PDF)
doc/tina/$(TINA_PDF):
	$(CURL) $@ $(TINA_DOC)
