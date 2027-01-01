RF += ref/pdf/toe_tpu.pdf
ref/pdf/toe_tpu.pdf:
	$(CURL) $@ https://portal.tpu.ru/SHARED/a/AGS/teaching/books/textbook.pdf

RF += ref/pdf/toe_tpu_part1.pdf
ref/pdf/toe_tpu_part1.pdf:
	$(CURL) $@ https://portal.tpu.ru/SHARED/p/PUSTYNNIKOV/lekcion/Tab1/Tab/theoretical_foundations_of_electrical_engineering.pdf

RF += ref/pdf/toe_bgatu.pdf
ref/pdf/toe_bgatu.pdf:
	$(CURL) $@ https://bsatu.by/sites/default/files/field/publikatsiya_file/teoreticheskie-osnovy-elektrotehniki.pdf

RF += ref/pdf/toe_sut.pdf
ref/pdf/toe_sut.pdf:
	$(CURL) $@ https://www.sut.ru/new_site/images/blocks/1652959986.pdf

RF += ref/pdf/toe_tstu.pdf
ref/pdf/toe_tstu.pdf:
	$(CURL) $@ https://www.academia.edu/67799696/

RF += ref/pdf/toe_dalgau.pdf
ref/pdf/toe_dalgau.pdf:
	$(CURL) $@ http://irbis.dalgau.ru/DigitalLibrary/UMM_vo/55.pdf

RF += ref/pdf/bessonov_chains.pdf
ref/pdf/bessonov_chains.pdf:
	$(CURL) $@ https://urss.ru/PDF/add_ru/189965-1.pdf

## Задачники (доступны онлайн)

RF += ref/pdf/tasks_tpu.pdf
ref/pdf/tasks_tpu.pdf:
	$(CURL) $@ https://portal.tpu.ru/departments/kafedra/ese/yhebmetod/ele%20toe/Tab2/cbor_po_ele.pdf

RF += ref/pdf/bessonov_tasks.pdf
ref/pdf/bessonov_tasks.pdf:
	$(CURL) $@ https://rgr-toe.ru/file-archive/9/105/

RF += ref/pdf/tasks_chains.pdf
ref/pdf/tasks_chains.pdf:
	$(CURL) $@ https://ru.scribd.com/document/501402414/

RF += ref/pdf/tasks_chain_theory.pdf
ref/pdf/tasks_chain_theory.pdf:
	$(CURL) $@ https://studfile.net/preview/6318544/

RF += ref/pdf/fufaeva_tasks.pdf
ref/pdf/fufaeva_tasks.pdf:
	$(CURL) $@ https://edu.sibkeu.ru/pluginfile.php/882894/mod_folder/content/0/3.%20Фуфаева%20Л_%20И_%20-%20Сборник%20практических%20задач%20по%20электротехнике%20-%202012.pdf

RF += ref/pdf/tasks_academia.pdf
ref/pdf/tasks_academia.pdf:
	$(CURL) $@ https://academia-moscow.ru/ftp_share/_books/fragments/fragment_22966.pdf

RF += ref/pdf/tasks_archive.pdf
ref/pdf/tasks_archive.pdf:
	$(CURL) $@ https://rgr-toe.ru/file-archive/9/

## Моделирование схем (Qucs-S / SPICE, открытая документация)

RF += ref/pdf/qucs_s_doc.pdf
ref/pdf/qucs_s_doc.pdf:
	$(CURL) $@ https://qucs-s-help.readthedocs.io/

RF += ref/pdf/qucs_s_doc_pdf.pdf
ref/pdf/qucs_s_doc_pdf.pdf:
	$(CURL) $@ https://media.readthedocs.org/pdf/qucs-s-help/latest/qucs-s-help.pdf

RF += ref/pdf/qucs_s_tutorial.pdf
ref/pdf/qucs_s_tutorial.pdf:
	$(CURL) $@ https://ra3xdh.github.io/pdf/qucs_s_tutorial.pdf

RF += ref/pdf/qucs_guide.pdf
ref/pdf/qucs_guide.pdf:
	$(CURL) $@ https://library.tsilikin.ru/Руководства/ПО/Qucs/QucsUserGuide_ru.pdf

RF += ref/pdf/qucs_workbook.pdf
ref/pdf/qucs_workbook.pdf:
	$(CURL) $@ https://qucs.sourceforge.net/docs/workbook_ru.pdf

RF += ref/pdf/qucs_s_quickstart.pdf
ref/pdf/qucs_s_quickstart.pdf:
	$(CURL) $@ https://ecircuit.ru/wp-content/uploads/2022/08/Qucs-S-Быстрый-старт.pdf

RF += ref/pdf/qucsstudio_guide.pdf
ref/pdf/qucsstudio_guide.pdf:
	$(CURL) $@ http://www.gunthard-kraus.de/qucsstudio/qs_tutorial_ru_p1.pdf

RF += ref/pdf/ngspice_manual.pdf
ref/pdf/ngspice_manual.pdf:
	$(CURL) $@ https://ngspice.sourceforge.io/docs/ngspice-html-manual/manual.xhtml
