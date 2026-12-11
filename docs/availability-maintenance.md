# Disponibilità e segnalazioni

Il controllo server viene eseguito il lunedì alle 10:00 Europe/Rome tramite Supabase Cron. Il worker elabora piccoli lotti con lease e ripetizioni limitate. TMDb/JustWatch indica offerte in abbonamento, gratuite o con pubblicità per l’Italia; noleggio e acquisto non equivalgono a disponibilità. Un paese assente è un dato sconosciuto. Il controllo non ricostruisce URL diretti né rimuove automaticamente collegamenti: segnala le discrepanze. Jellyfin resta gestito dalla sincronizzazione locale.

Le segnalazioni nascondono il link conservando URL e motivazione; catalogo > Disponibilità da verificare consente di correggere, nascondere, rimuovere o riattivare esplicitamente. I cambiamenti restano bozze fino al Salva globale. Il cambio piattaforma riusa la scelta e ricomincia il timer senza duplicare statistiche o consumare una seconda scelta giornaliera.

Outbox privata con email idempotenti e tentativi limitati. Il bridge Gmail supporta payload firmati v1 e v2: aggiornare la versione della distribuzione Apps Script con integrations/gmail/Code.gs per oggetto e corpo completi; prima dell’aggiornamento resta attivo il messaggio compatibile v1. Non inserire segreti nel repository. Il worker usa un token dedicato conservato in Vault, mai la chiave service-role nel Cron.

Verifica: test SQL transazionali con rollback per segnalazione/deduplicazione/cambio piattaforma, conservazione URL e nessuna penalità; simulazione controllo con dato mancante e blocco manuale; controlli sintassi moduli e parser provider italiano.
