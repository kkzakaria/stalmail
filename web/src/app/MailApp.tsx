// Application de messagerie (spec §7) : route ↔ store, push, actions optimistes avec annulation, modales, toasts.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { JmapError, result, type Client, type JmapAccount } from '../jmap/client';
import { emailInit, type ComposeInit } from '../jmap/compose';
import { rolesOf, type Action, type ListItem, type ListParams, type View } from '../jmap/mail';
import { deleteDraft, fromOf, inliner, loadEmail, loadIdentities, pickIdentity, saveDraft, updateIdentity, type Identity, type IdentityPatch } from '../jmap/send';
import { useCalendar, type CalendarStore } from '../jmap/calendarStore';
import { useContacts, type ContactStore } from '../jmap/contactStore';
import { startPush, type CalendarAlert } from '../jmap/push';
import { alertIndex, alertTag } from '../jmap/webpush';
import { suggest } from '../jmap/suggest';
import { useStore, type NewMail, type Store } from '../jmap/store';
import { t } from '../strings';
import { nameOf, type Label } from '../ui/bits';
import { Composer } from '../ui/Composer';
import { exactRecent, recentCalls, type RecentMail } from '../jmap/contactMail';
import { AgendaView } from '../ui/agenda/AgendaView';
import { PushHelp, type HelpCause } from '../ui/agenda/PushHelp';
import { ContactsView } from '../ui/contacts/ContactsView';
import { Help } from '../ui/Help';
import { Icon } from '../ui/icons';
import { MailList } from '../ui/MailList';
import { ConfirmModal } from '../ui/Modal';
import type { Point } from '../ui/Popover';
import { Reader } from '../ui/Reader';
import { RowMenu } from '../ui/RowMenu';
import { createFiltersApi, forwardRuleCount, globalForward, matchesSender, PartialSwapError, vacationState, type GlobalForward, type RuleForm, type SenderKind, type Vacation } from '../jmap/filters';
import { BlockModal } from '../ui/BlockModal';
import { applySender, canBlockDomain, StillListed } from './block';
import { Settings } from '../ui/Settings';
import { Sidebar } from '../ui/Sidebar';
import { rememberAccount } from './account';
import { isMove, toastFor, viewActions } from './actions';
import { labelsOf, loadLabelColors, removeLabelColor, saveLabelColor } from './labels';
import { chime, summary, systemNotify, unlockOnFirstGesture } from './notify';
import { applyAppearance, getPrefs, usePrefs } from './prefs';
import { watchUpdate } from './update';
import { alertContent, disableReminders, enableReminders, getReminders, notifyAlert, reminderPrompt, startMissedCheck, startReminders, writeAlertIndex } from './reminders';
import { navigate, newTab, useRoute, withThread, type Route } from './route';
import { applyTheme, getTheme, type Theme } from './theme';
import { useMailView } from './useMailView';
import { useMedia } from './useMedia';
import { useSend } from './useSend';
import { useShortcuts } from './useShortcuts';
import { useToast } from './useToast';

const SHARED_POLL_MS = 60_000;
const RELOGIN_KEY = 'stalmail.calendarRelogin';
const ARRIVAL_WINDOW_MS = 6_000; // durée d'un toast à action

const viewOf = (r: Route): View | null =>
  r.name === 'folder' ? { kind: 'folder', folder: r.folder } : r.name === 'label' ? { kind: 'label', id: r.id } : r.name === 'search' ? { kind: 'search', q: r.q } : null;
const threadOf = (r: Route) => (r.name === 'folder' || r.name === 'label' || r.name === 'search' ? r.threadId : undefined);

export function MailApp({ client, store, contacts, calendar, onLogout }: { client: Client; store: Store; contacts: ContactStore; calendar: CalendarStore; onLogout: () => void }) {
  const route = useRoute();
  const s = useStore(store);
  const cs = useContacts(contacts); // carnet indisponible : listes vides, la rédaction fonctionne quand même
  const cal = useCalendar(calendar);
  const calStatus = cal.status;
  const touch = useMedia('(hover: none) and (pointer: coarse)');
  const [theme, setTheme] = useState<Theme>(getTheme);
  const [navOpen, setNavOpen] = useState(false);
  const [userSheet, setUserSheet] = useState(false); // téléphone : menu du compte en feuille
  const [confirm, setConfirm] = useState<{ kind: 'logout' } | { kind: 'destroy'; ids: string[] } | { kind: 'label'; label: Label } | null>(null);
  const [colors, setColors] = useState(loadLabelColors);
  const [rowMenu, setRowMenu] = useState<{ threadId: string; at: Point } | null>(null);
  const [boot, setBoot] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const { toast, show, offer, dismiss } = useToast();
  const [pushDialog, setPushDialog] = useState<'allow' | HelpCause | null>(null); // rappels : autorisation ou aide
  // Nouvelle version en ligne : bandeau jusqu'au rechargement ; fermé, il ne revient que pour une version plus récente (rechargement jamais forcé).
  const [stale, setStale] = useState<string | null>(null);
  const updateDismissed = useRef<string | null>(null); // script de la version écartée : une plus récente rouvre le bandeau
  const updates = useRef<ReturnType<typeof watchUpdate> | null>(null);
  useEffect(() => {
    const w = watchUpdate((script) => script !== updateDismissed.current && setStale(script));
    updates.current = w;
    return () => { w.stop(); updates.current = null; };
  }, []);
  // Rappels sans notification du navigateur : seul canal, gardés jusqu'au clic (aucun délai, jamais remplacés).
  const [alerts, setAlerts] = useState<{ key: string; msg: string; open: () => void }[]>([]);
  const [compose, setCompose] = useState<{ key: number; init: ComposeInit } | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [addresses, setAddresses] = useState<string[]>([]); // adresses de toutes les identités du compte
  const [canSend, setCanSend] = useState(true); // faux sur une boîte partagée sans identité d'envoi
  const canSendRef = useRef(true);
  canSendRef.current = canSend;
  const identityRef = useRef<Identity | null>(null);
  identityRef.current = identity;
  const identityLoad = useRef<Promise<Identity | null> | null>(null);
  const composeOpen = useRef(false);
  composeOpen.current = !!compose;
  // Un seul éditeur à la fois ; false si refusé (l'appelant garde alors sa saisie).
  const openCompose = useCallback((init: ComposeInit) => {
    if (composeOpen.current) return show(t.compose.alreadyOpen), false;
    if (!canSendRef.current) return show(t.accounts.noSend), false;
    composeOpen.current = true;
    setCompose({ key: Date.now(), init });
    return true;
  }, [show]);
  const send = useSend(client, store, show, openCompose);
  // Un cache d'images intégrées par éditeur ouvert.
  const inline = useMemo(() => inliner(client.upload), [client, compose?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const newMessage = useCallback((to = '') => openCompose({ to, cc: '', bcc: '', subject: '', html: '', attachments: [], inline: [], inReplyTo: null, references: null }), [openCompose]);
  const view = viewOf(route);
  const viewKey = view ? JSON.stringify(view) : '';
  const threadId = threadOf(route);
  const mv = useMailView(viewKey);
  const labels = useMemo(() => labelsOf(s.mailboxes, colors), [s.mailboxes, colors]);
  // Stable tant que le dossier ne change pas (ouvrir un fil change la route) : les lignes de la liste sont mémorisées.
  const actsKey = route.name === 'folder' ? route.folder : route.name;
  const acts = useMemo(() => viewActions(route), [actsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const session = client.session();
  const username = session?.username ?? '';
  const renderAccount = session?.accountId;
  const account = session?.accounts.find((a) => a.id === session.accountId);
  const filtersApi = useMemo(() => createFiltersApi(client), [client]);
  const shared = !!session && session.accountId !== session.primaryAccountId;
  // Réponse automatique (compte principal seulement) : relue au démarrage, après enregistrement, à la reconnexion et au retour d'onglet.
  const [vacation, setVacation] = useState<Vacation | null>(null);
  const readVacation = useCallback(() => {
    if (shared || !client.session()) return;
    void filtersApi.vacation().then(setVacation, () => undefined); // échec : le bandeau garde son état
  }, [shared, client, filtersApi]);
  // Transfert global (même cycle de lecture ; lu ici pour les rappels de la liste).
  const [forward, setForward] = useState<GlobalForward | null>(null);
  const [others, setOthers] = useState(0); // transferts actifs hors règle globale
  const readForward = useCallback(() => {
    if (shared || !client.session()) return;
    void filtersApi.rules().then((r) => {
      const g = globalForward(r);
      setForward(g);
      setOthers(forwardRuleCount(r.filter((x) => x.id !== g?.rule.id)));
    }, () => undefined);
  }, [shared, client, filtersApi]);
  const vacationRef = useRef(() => { readVacation(); readForward(); });
  vacationRef.current = () => { readVacation(); readForward(); };
  const inSettings = route.name === 'settings';
  // Retour sur le compte principal ou sortie des réglages : relire (les règles ont pu changer).
  useEffect(() => {
    if (shared) { setForward(null); setOthers(0); return setVacation(null); }
    if (!inSettings) vacationRef.current();
  }, [shared, inSettings]);
  useEffect(() => {
    if (shared) return;
    const on = () => document.visibilityState === 'visible' && vacationRef.current();
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [shared]);
  const [vacationRev, setVacationRev] = useState(0); // « Annuler » : la rubrique Tri et alertes relit sa carte
  const [rulesRev, setRulesRev] = useState(0);
  const vstate = vacation && !shared ? vacationState(vacation, new Date()) : null;
  const stopForward = async () => {
    if (!forward) return;
    try {
      const id = forward.rule.id;
      await filtersApi.updateRule(id, { isEnabled: false });
      setForward({ ...forward, rule: { ...forward.rule, isEnabled: false } });
      // Annuler ne réécrit que l'interrupteur, puis relit l'état réel (la règle a pu changer entre-temps).
      const undo = async () => { await filtersApi.updateRule(id, { isEnabled: true }); readForward(); readVacation(); setRulesRev((n) => n + 1); };
      show(t.filters.forward.off, { label: t.toast.undo, run: () => void undo().catch(() => show(t.toast.undoFailed)) }, 10_000);
    } catch (e) {
      show(e instanceof JmapError && e.type === 'forbidden' ? t.filters.forward.forbidden : t.filters.forward.offFailed);
    }
  };
  const stopVacation = async () => {
    try {
      await filtersApi.setVacation({ isEnabled: false });
      setVacation((v) => (v ? { ...v, isEnabled: false } : v));
      const undo = async () => { await filtersApi.setVacation({ isEnabled: true }); readVacation(); setVacationRev((n) => n + 1); };
      show(t.filters.vacationOff, { label: t.toast.undo, run: () => void undo().catch(() => show(t.toast.undoFailed)) }, 10_000);
    } catch {
      show(t.filters.vacationOffFailed);
    }
  };
  // Adresses de l'utilisateur (identités + identifiant de connexion), minuscules : leurs messages ne sont jamais déplacés.
  // Vide tant que les identités ne sont pas chargées : les actions sont alors masquées.
  const mine = useMemo(() => (addresses.length ? [...new Set([...addresses, username.toLowerCase()])].filter(Boolean) : []), [addresses, username]);
  const direct = useRef(false); // « Toujours accepter » direct en cours : pas de double clic
  const folder = route.name === 'folder' ? route.folder : null;
  const [sender, setSender] = useState<{ kind: 'block' | 'accept'; target: string; threadId: string; warn: boolean; mine: string[] } | null>(null);
  const [editRule, setEditRule] = useState<RuleForm | null>(null);
  // Couleurs d'étiquettes propres au compte actif (identifiants de boîtes communs d'un compte à l'autre).
  const colorScope = shared ? session.accountId : undefined;
  useEffect(() => setColors(loadLabelColors(colorScope)), [colorScope]);
  // Nom affiché : celui du profil s'il est renseigné, sinon la partie locale de l'adresse (écart n° 7 du plan 4a).
  const email = shared && account ? account.name : username;
  const user = { email, name: (identity && fromOf(identity).name) || email.split('@')[0] };

  // Réglages, Aide, Contacts et Agenda occupent la place de la liste et du lecteur (spec §7.1 : /settings/:section, /help).
  const mode = route.name === 'settings' || route.name === 'help' || route.name === 'contacts' || route.name === 'agenda' ? route.name : null;
  const leave = useCallback(() => navigate({ name: 'folder', folder: 'inbox' }), []);
  const prefs = usePrefs();
  useEffect(() => applyAppearance(prefs), [prefs]);

  // Thème changé dans un autre onglet.
  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.key !== 'stalmail.theme') return;
      const v = getTheme();
      applyTheme(v);
      setTheme(v);
    };
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, []);

  // Boîtes, puis push une fois la session connue (sans elle, l'URL d'évènements est vide).
  useEffect(() => {
    let push: { stop: () => void } | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    let onVisible: (() => void) | undefined;
    let stopReminders: (() => void) | undefined;
    let stopMissed: (() => void) | undefined;
    const openAlert = (a: CalendarAlert) => navigate({ name: 'agenda', event: a.calendarEventId });
    const addAlert = (a: CalendarAlert, msg: string) => {
      const key = alertTag(a);
      setAlerts((l) => (l.some((x) => x.key === key) ? l : [...l, { key, msg, open: () => openAlert(a) }]));
    };
    let cancelled = false;
    void store.load().then(() => {
      if (cancelled || !client.session()) return;
      void contacts.load(); // un échec n'affecte pas le courrier (état 'error')
      void calendar.load(); // idem ; sans le scope calendars : état 'off'
      vacationRef.current();
      // Service worker, abonnement Web Push renouvelé (clé VAPID de la session) ; rien sans le scope calendars.
      if (client.session()!.calendars) stopReminders = startReminders(client);
      const types = `Email,Mailbox,ContactCard${client.session()!.calendars ? ',Calendar,CalendarEvent,CalendarAlert' : ''}`;
      push = startPush({
        types, url: () => client.session()?.eventSourceUrl ?? '', authed: client.authed,
        onChange: () => { void store.sync(); void contacts.sync(); void calendar.sync(); },
        onReconnect: () => { updates.current?.check(); vacationRef.current(); },
        onCalendarAlert: (a) => {
          const ev = calendar.getState().events.find((e) => e.id === a.calendarEventId);
          void notifyAlert(a, ev, () => openAlert(a), (title, body) => {
            addAlert(a, t.calendar.reminderToast(title, body));
            if (getPrefs().sound) chime();
          });
        },
      });
      if (client.session()!.calendars) {
        stopMissed = startMissedCheck({
          occurrences: calendar.occurrences, calendar: calendar.getState,
          show: (a, ev) => {
            const { title, body } = alertContent(a, ev);
            addAlert(a, t.calendar.missedToast(title, body));
          },
        });
      }
      // Boîtes partagées par un autre utilisateur : Stalwart n'envoie pas leurs changements sur le flux (seulement
      // ceux du compte et de ses groupes) ; relève périodique pour tout compte autre que le sien.
      const s = client.session()!;
      // Onglet masqué : pas de relève (elle reprend au retour, avec une synchronisation immédiate).
      if (s.accountId !== s.primaryAccountId) {
        poll = setInterval(() => document.visibilityState === 'visible' && void store.sync(), SHARED_POLL_MS);
        onVisible = () => document.visibilityState === 'visible' && void store.sync();
        document.addEventListener('visibilitychange', onVisible);
      }
    });
    return () => {
      cancelled = true;
      push?.stop();
      stopReminders?.();
      stopMissed?.();
      clearInterval(poll);
      if (onVisible) document.removeEventListener('visibilitychange', onVisible);
    };
  }, [store, contacts, calendar, client, boot]);

  // Arrivées : toast (sans écraser un « Annuler »), notification système en arrière-plan, son si activé.
  // Arrivées rapprochées (moins de 6 s) : le toast affiche leur total, pas seulement la dernière.
  const arrivals = useRef<{ at: number; list: NewMail[] }>({ at: 0, list: [] });
  useEffect(
    () =>
      store.onNewMail((list) => {
        const acct = client.session()?.accountId;
        // Ouvrir depuis une notification d'avant un changement de compte : on ne montre que l'application.
        const open = (threadId?: string) => {
          if (client.session()?.accountId !== acct) return;
          navigate(threadId ? { name: 'folder', folder: 'inbox', threadId } : { name: 'folder', folder: 'inbox' });
        };
        const prev = Date.now() - arrivals.current.at < ARRIVAL_WINDOW_MS ? arrivals.current.list : [];
        const all = [...prev, ...list.filter((m) => !prev.some((p) => p.id === m.id))];
        arrivals.current = { at: Date.now(), list: all };
        const one = all.length === 1 ? all[0].threadId : undefined;
        offer(summary(all).title, {
          label: one ? t.notify.open : t.notify.see,
          run: () => {
            arrivals.current = { at: 0, list: [] }; // vues : la suivante repart de zéro
            open(one);
          },
        });
        const p = getPrefs();
        if (p.notify) systemNotify(list, open);
        if (p.sound) chime();
      }),
    [store, offer, client],
  );
  // Son activé : le contexte audio est débloqué au premier geste après un rechargement (Safari/iOS).
  useEffect(() => {
    if (!getPrefs().sound) return;
    const once = unlockOnFirstGesture();
    return () => {
      window.removeEventListener('pointerdown', once);
      window.removeEventListener('keydown', once);
    };
  }, []);

  const params = useMemo<ListParams | null>(() => (view ? { view, chip: mv.chip, date: mv.date, sort: mv.sort } : null), [viewKey, mv.chip, mv.date, mv.sort]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (s.status === 'ready' && params) void store.showList(params);
  }, [s.status, params, store]);

  useEffect(() => {
    if (s.status !== 'ready') return;
    if (threadId) void store.openThread(threadId);
    else store.closeThread();
  }, [s.status, threadId, store]);

  // Identité d'envoi : celle de l'adresse de connexion (écart n° 7) ; chargée une fois, attendue par l'éditeur si besoin.
  // Un chargement lancé avant un changement de compte est ignoré à son retour (identité de l'ancien compte).
  const ensureIdentity = useCallback(() => {
    if (identityLoad.current) return identityLoad.current;
    const load: Promise<Identity | null> = loadIdentities(client).then(
      (list) => {
        if (identityLoad.current !== load) return null;
        const i = pickIdentity(list, client.session()?.username ?? '');
        setIdentity(i);
        setAddresses(list.map((x) => x.email.toLowerCase()));
        setCanSend(!!i);
        return i;
      },
      (e) => {
        if (identityLoad.current !== load) return null;
        identityLoad.current = null;
        if (e instanceof JmapError && e.type === 'forbidden') setCanSend(false); // boîte partagée en lecture
        return null;
      },
    );
    identityLoad.current = load;
    return load;
  }, [client]);
  useEffect(() => {
    if (s.status === 'ready') void ensureIdentity();
  }, [s.status, ensureIdentity]);

  // Correspondants (suggestions) : lus au premier besoin (rédaction, Agenda ou Contacts), pas au démarrage ; relus à
  // chaque ouverture de Contacts pour ne pas rester figés.
  const inContacts = route.name === 'contacts';
  const composing = !!compose || route.name === 'agenda';
  const corrBoot = useRef(-1);
  useEffect(() => {
    const session = client.session();
    if (s.status !== 'ready' || !session || !(inContacts || (composing && corrBoot.current !== boot))) return;
    corrBoot.current = boot;
    void contacts.loadCorrespondents(rolesOf(store.getState().mailboxes), session.username);
  }, [inContacts, composing, s.status, boot, client, contacts, store]);

  // Changer de compte (comptes de groupe, boîtes partagées) : tout est rechargé pour ce compte.
  const switchAccount = (a: JmapAccount) => {
    if (composeOpen.current) return show(t.compose.alreadyOpen);
    mv.clearChecks(); // les ids de fils se recoupent d'un compte à l'autre
    setRowMenu(null);
    client.setAccount(a.id);
    rememberAccount(a.id);
    store.reset();
    contacts.reset();
    calendar.reset();
    identityLoad.current = null;
    setIdentity(null);
    setAddresses([]);
    setCanSend(true);
    navigate({ name: 'folder', folder: 'inbox' });
    setBoot((b) => b + 1);
    show(t.accounts.active(a.name));
  };

  // Agenda Anniversaires recopié des contacts : au chargement des deux, puis à chaque changement des cartes.
  const bothReady = cs.status === 'ready' && calStatus === 'ready';
  useEffect(() => {
    if (bothReady) void calendar.syncBirthdays(cs.cards);
  }, [bothReady, cs.cards, calendar]);

  // Index lu par le service worker pour le texte des rappels (titres, instants, libellés ; aucun jeton).
  useEffect(() => {
    if (calStatus === 'ready') void writeAlertIndex(alertIndex(cal.events, cal.calendars, { reminder: t.calendar.pushReminder, verified: t.calendar.pushVerified }));
  }, [calStatus, cal.events, cal.calendars]);

  // Session ouverte avant l'agenda (jeton sans le scope calendars) : une reconnexion l'active ; proposée une fois par appareil.
  useEffect(() => {
    if (calStatus !== 'off' || localStorage.getItem(RELOGIN_KEY)) return;
    localStorage.setItem(RELOGIN_KEY, '1');
    show(t.calendar.relogin, { label: t.calendar.reloginAction, run: onLogout }, 15_000);
  }, [calStatus, show, onLogout]);

  // Premier rappel posé : autorisation demandée (permission jamais donnée) ou aide (push impossible) ; l'évènement
  // est enregistré quoi qu'il arrive.
  const beforeReminder = useCallback(async () => {
    setPushDialog(reminderPrompt()); // une seule fois par appareil
    return true;
  }, []);
  // Geste de l'utilisateur (« Autoriser », « Activer ») : permission puis abonnement, actif après vérification du serveur.
  const enable = async () => {
    setPushDialog(null);
    const ok = await enableReminders(client);
    const { status } = getReminders();
    if (ok) show(status === 'active' ? t.calendar.remindersOn : t.calendar.remindersPending);
    else if (status === 'ios-install' || status === 'unsupported' || status === 'no-server' || status === 'denied') setPushDialog(status);
    else if (status === 'error') show(t.calendar.remindersFailed);
  };

  // Boîte partagée sans réception (partage d'une seule boîte) : on ouvre la première boîte disponible.
  const noInbox = s.status === 'ready' && !rolesOf(s.mailboxes).inbox;
  useEffect(() => {
    if (noInbox && route.name === 'folder' && route.folder === 'inbox' && labels[0]) navigate({ name: 'label', id: labels[0].id }, { replace: true });
  }, [noInbox, route, labels]);

  // Profil et signature : enregistrés sur le serveur, l'identité locale suit (expéditeur, signature de l'éditeur).
  const saveIdentity = async (patch: IdentityPatch) => {
    // Appel tardif d'un ancien compte (fermeture de l'éditeur de signature) : ignoré, les ids se recoupent.
    const acct = client.session()?.accountId;
    if (renderAccount !== acct) return false;
    const i = identity ?? (await ensureIdentity());
    if (!i || client.session()?.accountId !== acct || (identityRef.current && i.id !== identityRef.current.id)) return false;
    try {
      await updateIdentity(client, i.id, patch);
      setIdentity((cur) => (cur && cur.id === i.id ? { ...cur, ...patch } : cur));
      show(t.settings.saved);
      return true;
    } catch {
      show(t.settings.saveFailed);
      return false;
    }
  };

  // Ouvrir pousse une entrée d'historique (le retour ferme la lecture) ; passer d'un fil à l'autre la remplace.
  const openThread = useCallback((id: string) => navigate(withThread(route, id), { replace: !!threadId, state: { opened: true } }), [route, threadId]);
  const closeThread = useCallback(() => {
    if ((history.state as { opened?: boolean } | null)?.opened) history.back();
    else navigate(withThread(route, undefined), { replace: true });
  }, [route]);

  const act = useCallback(
    async (a: Action, ids: string[]) => {
      if (!ids.length) return;
      if (a.type === 'destroy') {
        setConfirm({ kind: 'destroy', ids });
        return;
      }
      if (isMove(a)) {
        if (threadId && ids.includes(threadId)) closeThread();
        mv.clearChecks(); // les lignes quittent la vue ; étiqueter ou marquer garde la sélection
      }
      try {
        const undo = await store.act(a, ids);
        const msg = toastFor(a, ids.length, labels);
        if (!msg || (isMove(a) && !undo)) return;
        show(msg, undo ? { label: t.toast.undo, run: () => void undo().catch(() => show(t.toast.undoFailed)) } : undefined);
      } catch (e) {
        if (!(e instanceof JmapError && e.type === 'accountChanged')) show(t.toast.failed);
      }
    },
    [threadId, closeThread, mv, store, labels, show],
  );

  // Bloquer / toujours accepter : liste + déplacement des seuls messages de l'expéditeur, Annuler défait les deux.
  const applyToSender = async (list: SenderKind, entry: string, id: string, mine: string[]) => {
    setSender(null);
    const wholeThread = s.thread?.id === id && s.thread.emails.every((e) => e.from?.[0] && matchesSender(entry, e.from[0].email));
    try {
      const r = await applySender(list, entry, id, mine, filtersApi, (a, ids, only) => store.act(a, ids, only));
      if (r.kind === 'covered') return show(t.filters.covered(r.domain));
      if (threadId === id && wholeThread) closeThread();
      mv.clearChecks();
      show(list === 'blocked' ? t.block.blocked : t.block.accepted, { label: t.toast.undo, run: () => void r.undo().catch(() => show(t.toast.undoFailed)) });
    } catch (e) {
      if (e instanceof StillListed) show(t.block.stillListed);
      else if (e instanceof PartialSwapError) show(t.block.partialFailed);
      else if (!(e instanceof JmapError && e.type === 'accountChanged')) show(t.toast.failed);
    }
  };
  // L'avertissement Sieve ne vaut que si un script personnel est actif ; sans lui, « accepter » agit sans confirmation.
  const askSender = async (kind: 'block' | 'accept', target: string, id: string) => {
    if (direct.current) return;
    direct.current = true;
    try {
      // Adresses relues au clic (jamais depuis la fermeture du rendu) : un déplacement ne doit pas toucher un message de l'utilisateur.
      let own: string[];
      try {
        own = [...new Set([...(await loadIdentities(client)).map((x) => x.email.toLowerCase()), username.toLowerCase()])].filter(Boolean);
      } catch {
        return show(t.toast.failed);
      }
      if (!own.length) return show(t.toast.failed);
      const warn = await filtersApi.foreignSieve().catch(() => false);
      if (kind === 'accept' && !warn) return await applyToSender('safe', target, id, own);
      setSender({ kind, target, threadId: id, warn, mine: own });
    } finally {
      direct.current = false;
    }
  };
  // Identités non chargées (échec au démarrage) : relance à l'ouverture d'un menu ou d'une conversation.
  useEffect(() => {
    if (s.status === 'ready' && !addresses.length && (rowMenu || threadId)) void ensureIdentity();
  }, [rowMenu, threadId, addresses.length, s.status, ensureIdentity]);
  const similar = (target: string) => {
    setEditRule({ name: '', field: 'from', op: 'is', values: [target], moveTo: null, labels: [], seen: false, flag: false, forward: null });
    navigate({ name: 'settings', section: 'filters' });
  };

  const destroy = async (ids: string[]) => {
    setConfirm(null);
    if (threadId && ids.includes(threadId)) closeThread();
    mv.clearChecks();
    try {
      await store.act({ type: 'destroy' }, ids);
      show(t.toast.destroy(ids.length));
    } catch {
      show(t.toast.failed);
    }
  };

  // Étiquette créée depuis un menu : couleur choisie gardée sur cet appareil, appliquée aux fils visés.
  const createLabel = async (name: string, color: string, ids: string[]) => {
    try {
      const id = await store.createLabel(name);
      setColors((c) => saveLabelColor(c, id, color, colorScope));
      if (ids.length) await store.act({ type: 'label', id, on: true }, ids);
      show(t.toast.labelCreated(name));
    } catch (e) {
      show(e instanceof JmapError && e.type === 'alreadyExists' ? t.settings.labelExists(name) : t.toast.failed);
    }
  };
  // Réglages → Étiquettes : couleur sur cet appareil ; nom et suppression sur le serveur.
  const labelOps = {
    onCreate: (name: string, color: string) => void createLabel(name, color, []),
    onRename: async (id: string, name: string) => {
      try {
        await store.renameLabel(id, name);
        show(t.settings.saved);
        return true;
      } catch (e) {
        show(e instanceof JmapError && e.type === 'alreadyExists' ? t.settings.labelExists(name) : t.settings.saveFailed);
        return false;
      }
    },
    onRecolor: (id: string, color: string) => setColors((c) => saveLabelColor(c, id, color, colorScope)),
    onDelete: (label: Label) => setConfirm({ kind: 'label', label }),
  };
  const deleteLabel = async (label: Label) => {
    setConfirm(null);
    try {
      await store.deleteLabel(label.id);
      setColors((c) => removeLabelColor(c, label.id, colorScope));
      show(t.settings.labelDeleted(label.name));
      if (route.name === 'label' && route.id === label.id) navigate({ name: 'folder', folder: 'inbox' }, { replace: true });
    } catch (e) {
      if (e instanceof JmapError && e.type === 'mailboxHasChild') show(t.settings.labelHasChildren);
      else if (!(e instanceof JmapError && e.type === 'accountChanged')) show(t.toast.failed);
    }
  };

  // Dossier Brouillons : ouvrir une ligne rouvre le brouillon dans l'éditeur (écart n° 6).
  const inDrafts = route.name === 'folder' && route.folder === 'drafts';
  const openDraft = async (threadId: string) => {
    const row = s.list?.items.find((i) => i.threadId === threadId);
    if (!row) return;
    const acct = client.session()?.accountId;
    try {
      const init = emailInit(await loadEmail(client, row.id));
      if (client.session()?.accountId !== acct) return; // compte changé pendant le chargement
      openCompose(init);
    } catch {
      show(t.toast.failed);
    }
  };
  const menuItem = rowMenu ? s.list?.items.find((i) => i.threadId === rowMenu.threadId) : undefined;

  const refresh = async () => {
    setRefreshing(true);
    await store.sync();
    setRefreshing(false);
  };

  const onQuery = (q: string) => {
    if (q.trim()) navigate({ name: 'search', q: q.trim() }, { replace: route.name === 'search' });
    else if (route.name === 'search') navigate({ name: 'folder', folder: 'inbox' });
  };

  const title =
    route.name === 'folder' ? t.folders[route.folder] : route.name === 'label' ? (labels.find((l) => l.id === route.id)?.name ?? '') : route.name === 'search' ? t.list.searchTitle(route.q) : '';
  const sentLike = route.name === 'folder' && (route.folder === 'sent' || route.folder === 'drafts');
  const leadOf = (i: ListItem) => (sentLike ? `${t.list.to} ${(i.to ?? []).map(nameOf).join(', ')}` : nameOf(i.from?.[0]));
  const order = (s.list?.items ?? []).map((i) => i.threadId);
  const onAct = (a: Action, ids: string[]) => void act(a, ids);

  const items = s.list?.items ?? [];
  // Conversation visée : celle qui est ouverte, sinon la ligne qui a le focus.
  const current = () => threadId ?? (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-thread]')?.dataset.thread;
  // Hors de la messagerie (réglages, aide), les raccourcis de liste et de conversation n'agissent pas.
  const inMail = (f: () => void) => () => {
    if (!mode) f();
  };
  useShortcuts({
    search: inMail(() => document.querySelector<HTMLInputElement>('.search input')?.focus()),
    escape: () => {
      mv.clearChecks();
      setNavOpen(false);
      setRowMenu(null);
      if (route.name === 'help' && !navOpen && !rowMenu) leave(); // Échap ferme d'abord ce qui est ouvert
    },
    go: (folder) => navigate({ name: 'folder', folder }),
    step: (dir) => {
      if (mode || !order.length) return;
      const i = order.indexOf(current() ?? '');
      const next = order[i === -1 ? 0 : Math.max(0, Math.min(order.length - 1, i + dir))];
      if (next !== threadId) openThread(next);
    },
    close: inMail(() => {
      if (threadId) closeThread();
    }),
    archive: () => {
      const id = !mode && current();
      if (id && acts.primary) onAct(acts.primary.a, [id]);
    },
    trash: () => {
      const id = !mode && current();
      if (id) onAct(acts.del.a, [id]);
    },
    star: () => {
      const id = !mode && acts.organize && current();
      if (!id) return;
      const row = items.find((i) => i.threadId === id);
      const flagged = row ? !!row.keywords.$flagged : !!s.thread?.emails.some((e) => e.keywords.$flagged);
      onAct({ type: 'flag', on: !flagged }, [id]);
    },
    select: () => {
      const id = !mode && current();
      if (id) mv.toggleCheck(id, order, false);
    },
    compose: () => {
      if (!compose) newMessage();
    },
    help: () => {
      if (route.name !== 'help') navigate({ name: 'help' }); // pas d'entrée d'historique en double
    },
  });

  return (
    <div className="app-frame" data-screen="auto">
      <div className={'app' + (threadId ? ' reading' : '') + (touch ? ' touch' : '') + (navOpen ? ' nav-open' : '') + (mode ? ` ${mode}-mode` : '')}>
        <Sidebar
          user={user}
          accounts={session?.accounts ?? []}
          accountId={session?.accountId ?? ''}
          onSwitchAccount={(a) => {
            setNavOpen(false);
            switchAccount(a);
          }}
          mailboxes={s.mailboxes}
          labels={labels}
          route={route}
          open={navOpen}
          loading={s.status !== 'ready'}
          theme={theme}
          onTheme={(v) => {
            applyTheme(v, true);
            setTheme(v);
          }}
          onNavigate={(r) => {
            setNavOpen(false);
            navigate(r);
          }}
          onClose={() => setNavOpen(false)}
          onCreateLabel={(n, c) => void createLabel(n, c, [])}
          onDeleteLabel={(label) => setConfirm({ kind: 'label', label })}
          onLogout={() => setConfirm({ kind: 'logout' })}
          onCompose={() => {
            setNavOpen(false);
            newMessage();
          }}
          sheet={userSheet}
          onCloseSheet={() => setUserSheet(false)}
        />
        {route.name === 'settings' ? (
          <Settings
            section={route.section}
            email={email}
            identity={identity}
            onSaveIdentity={saveIdentity}
            labels={labels}
            labelOps={labelOps}
            filters={shared ? null : filtersApi}
            mailboxes={s.mailboxes}
            onVacationChange={setVacation}
            mine={mine}
            onForwardChange={setForward}
            vacationRev={vacationRev}
            rulesRev={rulesRev}
            editRule={editRule}
            onEditRuleDone={() => setEditRule(null)}
            ensureArchive={store.ensureArchive}
            onToast={(msg, action) => show(msg, action, action ? 10_000 : undefined)}
            theme={theme}
            onTheme={(v) => {
              applyTheme(v, true);
              setTheme(v);
            }}
            onSection={(section) => navigate({ name: 'settings', section }, { replace: true })}
            onClose={leave}
            onOpenNav={() => setNavOpen(true)}
            onEnableReminders={() => void enable()}
            onPushHelp={setPushDialog}
            calendarOff={calStatus === 'off'}
            onRelogin={onLogout}
          />
        ) : route.name === 'help' ? (
          <Help onClose={leave} onOpenNav={() => setNavOpen(true)} onOpenFilters={() => navigate({ name: 'settings', section: 'filters' })} />
        ) : route.name === 'contacts' ? (
          <ContactsView store={contacts} state={cs} me={client.session()?.username ?? ''} fetchRecent={(emails) => client.request(recentCalls(emails)).then((r) => exactRecent(result<{ list: RecentMail[] }>(r, 'g').list, emails))} tab={route.tab} id={route.id} onCompose={(to) => newMessage(to)} onToast={(msg) => show(msg)} onOpenNav={() => setNavOpen(true)} />
        ) : route.name === 'agenda' ? (
          <AgendaView store={calendar} state={cal} route={route} onLogout={onLogout} onOpenNav={() => setNavOpen(true)} suggest={(q, exclude) => suggest(q, cs.cards, cs.correspondents, exclude)} onToast={(msg) => show(msg)} beforeReminder={beforeReminder} contactId={(uid) => cs.cards.find((c) => c.uid === uid)?.id} />
        ) : (
          <>
            <MailList
              title={title}
              list={s.list}
              booting={s.status === 'idle' || s.status === 'loading'}
              error={s.status === 'error' || s.list?.status === 'error'}
              labels={labels}
              leadOf={leadOf}
              selectedId={threadId}
              checked={mv.checked}
              touch={touch}
              acts={acts}
              user={user}
              query={route.name === 'search' ? route.q : ''}
              chip={mv.chip}
              date={mv.date}
              sort={mv.sort}
              refreshing={refreshing}
              onRetry={() => (s.status === 'error' ? setBoot((b) => b + 1) : void store.retryList())}
              onQuery={onQuery}
              onChip={mv.setChip}
              onDate={mv.setDate}
              onSort={() => mv.setSort((d) => (d === 'desc' ? 'asc' : 'desc'))}
              onRefresh={() => void refresh()}
              onOpen={(id) => (inDrafts ? void openDraft(id) : openThread(id))}
              onOpenTab={inDrafts ? undefined : (id, e) => newTab(e, withThread(route, id))}
              onMore={() => void store.loadMore()}
              onCheck={(id, range) => mv.toggleCheck(id, order, range)}
              onCheckAll={() => mv.toggleAll(order)}
              onClearChecks={mv.clearChecks}
              onAct={onAct}
              onMenu={(threadId, at) => setRowMenu({ threadId, at })}
              onCreateLabel={(n, c, ids) => void createLabel(n, c, ids)}
              onOpenNav={() => setNavOpen(true)}
              onOpenUserMenu={() => setUserSheet(true)}
              banner={(vstate || (!shared && (forward?.rule.isEnabled || others > 0))) && (
                <>
                  {vstate && (
                    <div className="vac-banner" role="status">
                      <Icon name="clock" size={16} />
                      <span>{vstate.kind === 'active' ? t.filters.bannerActive : t.filters.bannerScheduled(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' }).format(vstate.from))}</span>
                      <button type="button" className="btn-soft" onClick={() => void stopVacation()}>{t.filters.bannerOff}</button>
                    </div>
                  )}
                  {!shared && forward?.rule.isEnabled && (
                    <div className="vac-banner forward" role="status">
                      <Icon name="forward" size={16} />
                      <span>{t.filters.forward.banner(forward.to)}</span>
                      <button type="button" className="btn-soft" onClick={() => void stopForward()}>{t.filters.forward.bannerOff}</button>
                    </div>
                  )}
                  {!shared && others > 0 && (
                    <div className="vac-banner" role="status">
                      <Icon name="forward" size={16} />
                      <span>{t.filters.forward.bannerRules(others)}</span>
                      <button type="button" className="btn-soft" onClick={() => navigate({ name: 'settings', section: 'filters' })}>{t.filters.forward.bannerSee}</button>
                    </div>
                  )}
                </>
              )}
            />
            <Reader thread={s.thread} labels={labels} touch={touch} acts={acts} download={client.download} onAct={onAct} onCreateLabel={(n, c, ids) => void createLabel(n, c, ids)} onBack={closeThread} me={email} identity={identity} onQuickSend={(d) => (identity ? send(identity.id, d) : Promise.resolve(false))} onCompose={openCompose} calendar={calendar} shared={shared} junkId={rolesOf(s.mailboxes).junk} folder={folder} mine={mine} onBlock={(tg, id) => void askSender('block', tg, id)} onAccept={(tg, id) => void askSender('accept', tg, id)} onFilter={similar} />
          </>
        )}
        {compose ? (
          <Composer
            key={compose.key}
            init={compose.init}
            identity={identity}
            ensureIdentity={ensureIdentity}
            maxUpload={client.session()?.maxSizeUpload ?? 50_000_000}
            upload={client.upload}
            download={client.download}
            inline={inline}
            saveDraft={(d, previousId) => saveDraft(client, rolesOf(s.mailboxes), d, previousId)}
            deleteDraft={(id) => deleteDraft(client, id)}
            onSend={async (d, draftId, keep) => {
              const i = identity ?? (await ensureIdentity());
              return i ? send(i.id, d, draftId, keep) : false;
            }}
            onClose={(saved, lost = 0) => {
              setCompose(null);
              if (saved) show(lost ? t.compose.draftSavedWithout(lost) : t.compose.draftSaved);
              else if (lost) show(t.compose.attachmentsLost(lost));
            }}
            onError={(msg) => show(msg)}
            suggest={(q, exclude) => suggest(q, cs.cards, cs.correspondents, exclude)}
          />
        ) : (
          <button type="button" className="fab" aria-label={t.compose.new} title={t.compose.new} onClick={() => newMessage()}>
            <Icon name="compose" size={19} />
            <span className="fab-label">{t.compose.new}</span>
          </button>
        )}
      </div>
      {rowMenu && menuItem && (
        <RowMenu
          item={menuItem}
          labels={labels}
          acts={acts}
          touch={touch}
          at={rowMenu.at}
          folder={folder}
          mine={mine}
          shared={shared}
          onClose={() => setRowMenu(null)}
          onOpen={openThread}
          onSelect={(id) => mv.toggleCheck(id, order, false)}
          onAct={onAct}
          onCreateLabel={(n, c, ids) => void createLabel(n, c, ids)}
          onBlock={(tg, id) => void askSender('block', tg, id)}
          onAccept={(tg, id) => void askSender('accept', tg, id)}
          onFilter={similar}
        />
      )}
      <div className="toast-wrap" role="status" aria-live="polite">
        {alerts.map((a) => (
          <div key={a.key} className="toast">
            <span className="toast-msg">{a.msg}</span>
            <button type="button" onClick={() => { setAlerts((l) => l.filter((x) => x !== a)); a.open(); }}>{t.notify.open}</button>
            <button type="button" aria-label={t.calendar.reminderDismiss} title={t.calendar.reminderDismiss} onClick={() => setAlerts((l) => l.filter((x) => x !== a))}>
              <Icon name="x" size={14} />
            </button>
          </div>
        ))}
        {stale && (
          <div className="toast">
            <span className="toast-msg">{t.update.available}</span>
            <button type="button" onClick={() => location.reload()}>{t.update.reload}</button>
            <button type="button" aria-label={t.update.dismiss} title={t.update.dismiss} onClick={() => { updateDismissed.current = stale; setStale(null); }}>
              <Icon name="x" size={14} />
            </button>
          </div>
        )}
        {toast && (
          <div className="toast">
            <span className="toast-msg">{toast.msg}</span>
            <button type="button" onClick={() => { toast.action?.run(); dismiss(); }}>
              {toast.action?.label ?? t.toast.ok}
            </button>
          </div>
        )}
      </div>
      {sender?.kind === 'block' && (
        <BlockModal target={sender.target} domainOk={canBlockDomain(sender.target, sender.mine)} warn={sender.warn} onCancel={() => setSender(null)} onConfirm={(entry) => void applyToSender('blocked', entry, sender.threadId, sender.mine)} />
      )}
      {sender?.kind === 'accept' && (
        <ConfirmModal icon="check" title={t.block.acceptTitle} text={`${t.block.acceptText(sender.target)} ${t.filters.sieveWarning}`} cancel={t.block.cancel} confirm={t.block.acceptConfirm} primary onCancel={() => setSender(null)} onConfirm={() => void applyToSender('safe', sender.target, sender.threadId, sender.mine)} />
      )}
      {confirm?.kind === 'logout' && (
        <ConfirmModal icon="logout" title={t.logout.title} text={t.logout.text} cancel={t.logout.cancel} confirm={t.logout.confirm} onCancel={() => setConfirm(null)} onConfirm={() => { setConfirm(null); void disableReminders(client).finally(onLogout); }} />
      )}
      {pushDialog === 'allow' && (
        <ConfirmModal icon="bell" title={t.calendar.allowTitle} text={t.calendar.allowText} cancel={t.calendar.later} confirm={t.calendar.allow} primary onCancel={() => setPushDialog(null)} onConfirm={() => void enable()} />
      )}
      {pushDialog && pushDialog !== 'allow' && <PushHelp cause={pushDialog} onClose={() => setPushDialog(null)} />}
      {confirm?.kind === 'label' && (
        <ConfirmModal icon="tag" title={t.settings.deleteLabelTitle(confirm.label.name)} text={t.settings.deleteLabelText} cancel={t.settings.labelCancel} confirm={t.settings.deleteLabelConfirm} onCancel={() => setConfirm(null)} onConfirm={() => void deleteLabel(confirm.label)} />
      )}
      {confirm?.kind === 'destroy' && (
        <ConfirmModal icon="trash2" title={t.destroy.title(confirm.ids.length)} text={t.destroy.text} cancel={t.destroy.cancel} confirm={t.destroy.confirm} onCancel={() => setConfirm(null)} onConfirm={() => void destroy(confirm.ids)} />
      )}
    </div>
  );
}
