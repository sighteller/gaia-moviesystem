# Aggiornamento automatico dei link Jellyfin

Installazione: applicare `supabase/schema-jellyfin-links.sql` dopo
`supabase/schema-jellyfin-sync.sql`. Il servizio è stato aggiornato con consenso
esplicito dell'utente dopo la prova isolata; non è stata avviata una sincronizzazione
né una riscrittura dei collegamenti esistenti durante l'installazione.

Al termine di ogni snapshot completo `jellyfin_finish_sync` richiama
`jellyfin_refresh_links`. I link sono ricostruiti dagli item ID e server ID già
comunicati dal connettore Windows, senza reinstallarlo. `web_base_url` nello stato
privato del connettore conserva la base corrente `http://localhost:8096`: apre
Jellyfin sullo stesso computer. L'app Jellyfin della TV è indipendente. Per usare
Gaia su altri dispositivi occorre una base raggiungibile nella rete domestica.

I vecchi URL vengono sostituiti dai riferimenti agli item attualmente presenti.
Con versioni multiple si conserva quella già scelta se ancora valida, altrimenti
la selezione è deterministica. Per serie raggruppate da item classificati Movie,
non si crea un falso link alla serie usando un episodio. L'eventuale link a uno
di quei file viene rimosso; serve un item Series per aprire la scheda della serie.

La ricerca di associazioni storiche univoche per nome/tipo/anno, anche con anno
mancante e controllo TMDb, conserva archiviazioni e raggruppamenti dopo un cambio
di ID. I casi ambigui rimangono da verificare. Copertine scelte e link delle altre
piattaforme restano conservati. La funzione di manutenzione è SECURITY INVOKER e
callable solo da service_role; nessun nuovo permesso è stato concesso ai client.

## Verifiche e limiti

Il test usa esclusivamente dati fittizi in tabelle e funzioni `pg_temp`, usando lo
stesso codice con soli riferimenti allo schema temporaneo, e termina con ROLLBACK.
Il generatore rifiuta SQL che contenga riferimenti allo schema di produzione.

```text
node tests/prepare-jellyfin-links-isolated.mjs /percorso/temporaneo/test.sql
```

Test superati: cambio ID film, raggruppamento episodi con cambio ID, film archiviati,
copertine scelte, prefisso web, versioni multiple, link di altre piattaforme,
stabilità a ripetizione, snapshot incompleti e riduzioni anomale del catalogo.
L'iniziale proposta di test sui dati reali è stata rifiutata e non è stata eseguita.
La verifica dopo installazione conferma helper presente, chiamata da finish,
base prevista e permessi limitati al servizio. Nessun aggiornamento diretto di
titoli o URL reali è stato eseguito come test o manutenzione in questa attività.

Resta necessaria la sincronizzazione dal Windows dopo la scansione dei nuovi
percorsi Jellyfin, quindi una prova di apertura sul computer di casa. La riuscita
dei test di logica non equivale a una verifica della riproduzione sulla rete locale.
