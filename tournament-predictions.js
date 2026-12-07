(() => {
  const API = 'https://kwvbfqqeubisunidtckx.supabase.co/functions/v1/tournament-predictions';
  let settings = { enabled: true, locked: false };
  let sharedBracket = null;
  let sharedBracketUpdatedAt = '';
  let draft = null;
  let viewer = null;
  let leaderboard = [];
  let busy = false;
  let reloadAfterBusy = false;
  let syncTimer = null;
  let lastSyncFingerprint = '';
  let lastLineupFingerprint = '';
  let draftDirty = false;
  let sessionNeedsRefresh = false;

  // The independent header session keeper publishes its verified token here.
  // Fall back to the main page's shared lexical variables when available.
  const getKickSession = () => {
    if (window.danielKickSession) return window.danielKickSession;
    try { return localStorage.getItem('danielus25_kick_session') || ''; } catch { return ''; }
  };
  const getCurrentKickUser = () => {
    if (window.danielKickUser) return window.danielKickUser;
    try {
      const saved = JSON.parse(localStorage.getItem('danielus25_kick_user') || 'null');
      return saved && saved.user_id ? saved : null;
    } catch { return null; }
  };

  const authHeaders = () => getKickSession()
    ? { 'Content-Type': 'application/json', Authorization: 'Bearer ' + getKickSession() }
    : { 'Content-Type': 'application/json' };

  function bracketPayload() {
    return {
      name: tourneyState.name || 'Tournament',
      limit: Number(tourneyState.limit) || 8,
      players: tourneyState.bracketPlayers || [],
      rounds: tourneyState.rounds || [],
      results: tourneyState.results || [],
      activeMatch: tourneyState.activeMatch || null,
      ...(Array.isArray(tourneyState.bracketPlayers) && tourneyState.bracketPlayers.length === 0
        ? { _prediction_page_cleared: true }
        : {})
    };
  }

  function lineupFingerprint(bracket) {
    const players = Array.isArray(bracket?.players) ? bracket.players.map(player => ({
      name: String(typeof player === 'string' ? player : (player.name || player.username || '')),
      game: String(typeof player === 'string' ? '' : (player.game || ''))
    })) : [];
    return JSON.stringify({ name: bracket?.name || 'Tournament', players, firstRound: (bracket?.rounds?.[0] || []).map(match => ({ a: match.a, b: match.b })) });
  }

  function queuePredictionBracketSync(reset = false) {
    if (!window.kickDashboardAuthorized || !getKickSession()) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => publishBracket(reset), 450);
  }
  window.queuePredictionBracketSync = queuePredictionBracketSync;

  async function publishBracket(reset = false) {
    if (!window.kickDashboardAuthorized || !getKickSession()) return false;
    const bracket = bracketPayload();
    const fingerprint = JSON.stringify(bracket);
    const currentLineupFingerprint = lineupFingerprint(bracket);
    const resetPredictions = !!reset || (!!lastLineupFingerprint && currentLineupFingerprint !== lastLineupFingerprint);
    if (!reset && fingerprint === lastSyncFingerprint) return true;
    try {
      const response = await fetch(API + '/bracket', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          bracket,
          locked: !!tourneyState.guessesLocked || !!tourneyState.activeMatch || (tourneyState.results || []).length > 0,
          reset_predictions: resetPredictions
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not sync the tournament bracket.');
      sharedBracket = bracket;
      sharedBracketUpdatedAt = result.updated_at || new Date().toISOString();
      lastLineupFingerprint = currentLineupFingerprint;
      lastSyncFingerprint = fingerprint;
      tourneyState.bracketSyncPending = false;
      try { localStorage.setItem('danielus25_tournament_preview_v2', JSON.stringify(tourneyState)); } catch {}
      return true;
    } catch (error) {
      const status = document.getElementById('predictionStatus');
      if (status) status.textContent = error.message || 'Tournament bracket sync failed.';
      return false;
    }
  }

  async function setPredictionSettings(patch) {
    if (!window.kickDashboardAuthorized || !getKickSession()) return false;
    try {
      const response = await fetch(API + '/settings', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(patch)
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update bracket guesses.');
      if (typeof result.enabled === 'boolean') {
        settings.enabled = result.enabled;
        tourneyState.guessesOn = result.enabled;
      }
      if (typeof result.locked === 'boolean') { settings.locked = result.locked; tourneyState.guessesLocked = result.locked; }
      renderPredictions();
      let chatSent = null, chatError = null;
      if (typeof patch.enabled === 'boolean') {
        const content = patch.enabled
          ? '🧠 TOURNAMENT BRACKET GUESSES ARE NOW OPEN! Head to https://danielus25.github.io/daniels-website/#predictions to submit your bracket predictions before the tournament starts! 🎯'
          : '🧠 TOURNAMENT BRACKET GUESSES ARE NOW CLOSED! No more picks can be submitted. Good luck to everyone who entered! 🏆';
        try {
          const chatResponse = await fetch('https://kwvbfqqeubisunidtckx.supabase.co/functions/v1/bonus-hunt/tournament-chat', {
            method: 'POST', headers: authHeaders(), body: JSON.stringify({ content })
          });
          const chatResult = await chatResponse.json().catch(() => ({}));
          chatSent = chatResponse.ok && chatResult.chatSent === true;
          chatError = chatResult.chatError || chatResult.error || (chatSent ? null : 'Kick chat did not confirm the announcement.');
        } catch (chatFailure) {
          chatSent = false;
          chatError = chatFailure.message || 'Kick chat announcement failed.';
        }
      }
      return { ok: true, chatSent, chatError };
    } catch (error) {
      const status = document.getElementById('predictionStatus');
      if (status) status.textContent = error.message || 'Could not update bracket guesses.';
      return false;
    }
  }
  window.setPredictionSettings = setPredictionSettings;

  function escapeCurrentMatch(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  }
  function renderDanielCurrentMatch() {
    const panel = document.getElementById('currentMatchPanel');
    const heading = document.getElementById('currentMatchHeading');
    const details = document.getElementById('currentMatchDetails');
    if (!panel || !heading || !details) return;
    const active = tourneyState.activeMatch;
    const match = active ? tourneyState.rounds?.[Number(active.round)]?.[Number(active.match)] : null;
    if (!match || match.winner) { panel.hidden = true; return; }
    const a = tournamentSlotPlayer(match.a), b = tournamentSlotPlayer(match.b);
    const payouts = match.payouts || {};
    const buyA = tournamentPlayerBuyIn(a), buyB = tournamentPlayerBuyIn(b);
    const payA = payouts.a === undefined ? null : Number(payouts.a);
    const payB = payouts.b === undefined ? null : Number(payouts.b);
    const xA = payA !== null && buyA > 0 ? (payA / buyA).toFixed(2) + 'x' : '—';
    const xB = payB !== null && buyB > 0 ? (payB / buyB).toFixed(2) + 'x' : '—';
    const round = Number(active.round);
    heading.textContent = '▶ NOW PLAYING · ROUND ' + (round + 1) + ' · MATCH ' + (Number(active.match) + 1);
    details.innerHTML =
      '<strong>' + escapeCurrentMatch(displayName(match.a)) + '</strong> vs <strong>' + escapeCurrentMatch(displayName(match.b)) + '</strong><br>' +
      'Buy-ins: $' + buyA.toFixed(2) + ' vs $' + buyB.toFixed(2) + ' · Payouts: ' +
      (payA === null ? '—' : '$' + payA.toFixed(2)) + ' vs ' + (payB === null ? '—' : '$' + payB.toFixed(2)) +
      '<br><strong style="color:#ffbf83">X: ' + xA + ' vs ' + xB + '</strong>';
    panel.hidden = false;
  }
  window.renderDanielCurrentMatch = renderDanielCurrentMatch;

  function displayName(slot) {
    if (!slot) return 'TBD';
    const match = String(slot).match(/^Player (\d+)$/);
    if (!match) return String(slot);
    const player = typeof tournamentSlotPlayer === 'function' ? tournamentSlotPlayer(slot) : null;
    if (!player) return 'AWAITING ENTRY';
    const name = typeof tournamentPlayerLabel === 'function' ? tournamentPlayerLabel(player) : '';
    const game = typeof tournamentPlayerGame === 'function' ? String(tournamentPlayerGame(player) || '').trim() : '';
    return [name ? '@' + name : 'Tournament entry', game].filter(Boolean).join(' · ');
  }

  function buildDraftRounds() {
    // A cleared prediction-only bracket must stay blank even while the actual
    // Tournament tab still has its own players and rounds.
    if (sharedBracket?._prediction_page_cleared === true) return [];

    // Build every opening matchup from the complete published lineup. The
    // saved tournament rounds can lag behind individual ADD actions, so they
    // must not limit Bracket Guesses to only the first matchup.
    const lineup = Array.isArray(sharedBracket?.players) && sharedBracket.players.length
      ? sharedBracket.players
      : (Array.isArray(tourneyState.bracketPlayers) ? tourneyState.bracketPlayers : []);

    // Keep the shared lineup in the page's slot lookup state even when the
    // shared snapshot has incomplete/missing round data. displayName() and
    // tournamentSlotPlayer() resolve Player 1, Player 2, etc. from this array.
    if (lineup.length && (!Array.isArray(tourneyState.bracketPlayers) ||
        JSON.stringify(tourneyState.bracketPlayers) !== JSON.stringify(lineup))) {
      tourneyState.bracketPlayers = lineup.slice();
    }

    const limit = Math.max(2, Number(sharedBracket?.limit || tourneyState.limit) || 8);
    const playerCount = Math.min(limit, lineup.length);
    let first = [];
    if (playerCount) {
      for (let i = 0; i < playerCount; i += 2) {
        first.push({
          a: 'Player ' + (i + 1),
          b: i + 1 < playerCount ? 'Player ' + (i + 2) : 'BYE',
          winner: ''
        });
      }
    } else {
      first = sharedBracket
        ? (Array.isArray(sharedBracket.rounds) ? (sharedBracket.rounds[0] || []) : [])
        : (tourneyState.rounds?.[0] || []);
    }
    if (!first.length) return [];

    const old = draft?.rounds || [];
    const rounds = [first.map((match, index) => ({
      a: match.a,
      b: match.b,
      winner: [match.a, match.b].includes(old[0]?.[index]?.winner) ? old[0][index].winner : ''
    }))];

    // Render every round. Later-round opponents remain TBD until the viewer
    // picks winners in the preceding round.
    while (rounds[rounds.length - 1].length > 1) {
      const previous = rounds[rounds.length - 1];
      const next = [];
      for (let i = 0; i < previous.length; i += 2) {
        const left = previous[i];
        const right = previous[i + 1];
        const a = left?.winner || 'TBD';
        const b = right ? (right.winner || 'TBD') : 'BYE';
        next.push({ a, b, winner: b === 'BYE' && a !== 'TBD' ? a : '' });
      }
      const oldRound = old[rounds.length] || [];
      oldRound.forEach((match, index) => {
        if (next[index] && [next[index].a, next[index].b].includes(match.winner)) {
          next[index].winner = match.winner;
        }
      });
      rounds.push(next);
    }
    return rounds;
  }

  function renderPredictions() {
    const editor = document.getElementById('predictionEditor');
    const standings = document.getElementById('predictionStandings');
    const status = document.getElementById('predictionStatus');
    const submit = document.getElementById('submitPicks');
    const clear = document.getElementById('clearAllPicks');
    const clearPredictions = document.getElementById('clearAllPredictions');
    const lock = document.getElementById('lockStatus');
    const instructions = document.getElementById('instructions');
    const progressLabel = document.getElementById('pickProgress');
    const loginNotice = document.getElementById('loginNotice');
    if (!editor || !standings || !status || !submit) return;

    // Rebuild the bracket from scratch on every refresh or pick, never append duplicate rounds.
    editor.replaceChildren();
    if (clear) {
      const signedInName = String(viewer?.name || getCurrentKickUser()?.name || '').trim().replace(/^@/, '').toLowerCase();
      const authorized = window.kickDashboardAuthorized === true || ['jessicaedgar1997', 'danielus25'].includes(signedInName);
      clear.hidden = !authorized;
      clear.style.setProperty('display', authorized ? 'inline-flex' : 'none', 'important');
    }
    if (clearPredictions) {
      const signedInName = String(viewer?.name || getCurrentKickUser()?.name || '').trim().replace(/^@/, '').toLowerCase();
      const authorized = window.kickDashboardAuthorized === true || ['jessicaedgar1997', 'danielus25'].includes(signedInName);
      clearPredictions.hidden = !authorized;
      clearPredictions.style.setProperty('display', authorized ? 'inline-flex' : 'none', 'important');
    }
    if (lock) {
      lock.textContent = settings.locked ? 'PREDICTIONS LOCKED' : (!settings.enabled ? 'GUESSES CLOSED' : 'PICKS OPEN');
      lock.className = 'prediction-pill ' + (settings.locked || !settings.enabled ? 'locked' : 'open');
    }
    if (loginNotice) loginNotice.hidden = !!viewer;
    if (instructions) instructions.textContent = settings.locked
      ? 'The tournament has started. Picks are locked, and points update as official winners are selected.'
      : (!settings.enabled
        ? 'The organizer has turned guesses OFF. Check back when predictions reopen.'
        : 'Choose who you think will win each matchup. Your picks can be changed until guesses close or the tournament starts.');

    standings.innerHTML = '';
    if (!leaderboard.length) {
      standings.innerHTML = '<div class="prediction-empty">No predictions submitted yet. Be the first to make your picks!</div>';
    } else {
      const table = document.createElement('table');
      table.innerHTML = '<thead><tr><th>#</th><th>Kick viewer</th><th>Points</th><th>Correct</th></tr></thead>';
      const body = document.createElement('tbody');
      leaderboard.forEach((entry, index) => {
        const row = document.createElement('tr');
        const rank = document.createElement('td');
        rank.className = 'prediction-rank';
        rank.textContent = String(index + 1);
        const name = document.createElement('td');
        name.textContent = entry.username || 'Viewer';
        const points = document.createElement('td');
        points.textContent = String(Number(entry.points || 0));
        const correct = document.createElement('td');
        correct.textContent = Number(entry.correct || 0) + ' / ' + Number(entry.decided || 0);
        row.append(rank, name, points, correct);
        body.append(row);
      });
      table.append(body);
      standings.append(table);
    }

    status.textContent = settings.locked
      ? 'Predictions are locked because the tournament has started.'
      : (!settings.enabled
        ? 'Predictions are currently closed.'
        : (sessionNeedsRefresh
          ? 'The predictions service could not verify your Kick login.'
          : (!viewer ? 'Sign in with Kick to submit your picks.' : '')));

    const rounds = buildDraftRounds();
    if (!rounds.length) {
      editor.innerHTML = '<div class="prediction-empty">The organizer has not published a tournament bracket yet.</div>';
      submit.disabled = true;
      if (progressLabel) progressLabel.textContent = '';
      return;
    }
    if (!draft && viewer && settings.enabled && !settings.locked) draft = { rounds };
    // Always render the published bracket, even after guesses are locked or
    // when a viewer is signed out. The matchup buttons and Save control below
    // remain disabled unless the viewer is signed in and picks are open.
    if (!draft) draft = { rounds };
    draft.rounds = rounds;
    let total = 0, done = 0;
    rounds.forEach((round, roundIndex) => {
      const block = document.createElement('div');
      block.className = 'round-block';
      const heading = document.createElement('h4');
      heading.textContent = roundIndex === rounds.length - 1 && round.length === 1
        ? 'PREDICT THE CHAMPION'
        : 'PREDICTION ROUND ' + (roundIndex + 1);
      block.append(heading);
      round.forEach((match, matchIndex) => {
        const row = document.createElement('div');
        row.className = 'match-row';
        const label = document.createElement('strong');
        label.textContent = 'MATCH ' + (matchIndex + 1);
        row.append(label);
        const a = displayName(match.a), b = displayName(match.b);
        if (tournamentSlotPlayer(match.a) && tournamentSlotPlayer(match.b)) {
          total++;
          if (match.winner) done++;
        }
        [match.a, match.b].forEach(slot => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'tool-btn' + (match.winner === slot ? ' primary' : '');
          button.textContent = displayName(slot);
          button.disabled = !viewer || settings.locked || !settings.enabled || slot === 'BYE' || slot === 'TBD' || !tournamentSlotPlayer(slot);
          button.addEventListener('click', () => {
            match.winner = slot;
            draftDirty = true;
            draft.rounds = buildDraftRounds();
            renderPredictions();
          });
          row.append(button);
        });
        block.append(row);
      });
      editor.append(block);
    });
    if (progressLabel) progressLabel.textContent = done + ' / ' + total + ' matchups picked';
    const complete = rounds.length > 0 &&
      rounds[rounds.length - 1].length === 1 &&
      rounds.every(round => round.every(match => !!match.winner));
    submit.disabled = !viewer || settings.locked || !settings.enabled || !complete;
    submit.textContent = settings.locked ? 'PREDICTIONS LOCKED' : (!settings.enabled ? 'GUESSES CLOSED' : '💾 SAVE MY BRACKET');
  }

  async function loadPredictions() {
    if (busy) { reloadAfterBusy = true; return; }
    busy = true;
    reloadAfterBusy = false;
    try {
      const response = await fetch(API + '/snapshot', {
        cache: 'no-store',
        headers: getKickSession() ? { Authorization: 'Bearer ' + getKickSession() } : {}
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load bracket guesses.');

      settings = { enabled: data.enabled !== false, locked: !!data.locked };
      tourneyState.guessesOn = settings.enabled;
      tourneyState.guessesLocked = settings.locked;
      sharedBracket = data.bracket || null;
      sharedBracketUpdatedAt = data.updated_at || '';
      const nextLineupFingerprint = lineupFingerprint(sharedBracket);
      if (lastLineupFingerprint && nextLineupFingerprint !== lastLineupFingerprint) { draft = null; draftDirty = false; }
      lastLineupFingerprint = nextLineupFingerprint;
      leaderboard = Array.isArray(data.leaderboard) ? data.leaderboard : [];
      let cachedUser = null;
      try { cachedUser = JSON.parse(localStorage.getItem('danielus25_kick_user') || 'null'); } catch {}
      sessionNeedsRefresh = !!getKickSession() && !data.signed_in;
      viewer = getKickSession() && data.signed_in && (getCurrentKickUser() || cachedUser)
        ? { id: (getCurrentKickUser() || cachedUser).user_id, name: (getCurrentKickUser() || cachedUser).name }
        : null;

      if (!draftDirty) {
        if (data.viewer?.picks && Array.isArray(data.viewer.picks)) draft = { rounds: data.viewer.picks };
        else if (!settings.locked && settings.enabled && viewer) draft = { rounds: buildDraftRounds() };
        else draft = null;
      }

      const remoteWasCleared = sharedBracket?._prediction_page_cleared === true;
      const hasRemoteBracket = Array.isArray(sharedBracket?.rounds) && sharedBracket.rounds.length > 0;
      const hasLocalBracket = Array.isArray(tourneyState.bracketPlayers) && tourneyState.bracketPlayers.length > 0;
      const hasLocalEdit = !!tourneyState.updatedAt;
      const localDirty = !!tourneyState.bracketSyncPending;
      const localUpdatedAt = Date.parse(tourneyState.updatedAt || '') || 0;
      const remoteUpdatedAt = Date.parse(sharedBracketUpdatedAt || '') || 0;
      // A server-side clear is authoritative. It must not be mistaken for a
      // missing bracket, or stale browser storage can republish old players.
      if (remoteWasCleared) {
        tourneyState = {
          ...tourneyState,
          ...sharedBracket,
          players: Array.isArray(tourneyState.players) ? tourneyState.players : [],
          bracketPlayers: [],
          rounds: [],
          results: [],
          activeMatch: null,
          guessesOn: settings.enabled,
          guessesLocked: settings.locked,
          updatedAt: sharedBracketUpdatedAt,
          bracketSyncPending: false
        };
        try { localStorage.setItem('danielus25_tournament_preview_v2', JSON.stringify(tourneyState)); } catch {}
        if (typeof renderTourney === 'function') renderTourney();
      } else {
        // An organizer's pending local edit must win over an older shared snapshot.
        const remoteIsNewer = hasRemoteBracket && !localDirty && (!hasLocalEdit || remoteUpdatedAt > localUpdatedAt);
        if (hasRemoteBracket && (!window.kickDashboardAuthorized || remoteIsNewer)) {
          tourneyState = { ...tourneyState, ...sharedBracket, players: Array.isArray(tourneyState.players) ? tourneyState.players : [], bracketPlayers: Array.isArray(sharedBracket.players) ? sharedBracket.players : [], guessesOn: settings.enabled, guessesLocked: settings.locked, updatedAt: sharedBracketUpdatedAt, bracketSyncPending: false };
          try { localStorage.setItem('danielus25_tournament_preview_v2', JSON.stringify(tourneyState)); } catch {}
          if (typeof renderTourney === 'function') renderTourney();
        } else if (window.kickDashboardAuthorized && (hasLocalBracket || hasLocalEdit || localDirty) && !remoteWasCleared) {
          await publishBracket(false);
        }
      }

      if (typeof renderTourney === 'function') renderTourney();
      const account = document.getElementById('predictionAccountStatus');
      if (account) account.textContent = viewer
        ? 'Signed in as ' + (viewer.name || 'Kick viewer') + ' · one bracket per Kick account.'
        : (sessionNeedsRefresh
          ? 'Your saved Kick login is not currently verified by the predictions service. Sign out and sign back in with Kick.'
          : 'Sign in with Kick on Daniel’s website to submit your predictions.');
      renderPredictions();
    } catch (error) {
      const status = document.getElementById('predictionStatus');
      if (status) status.textContent = error.message || 'Could not load bracket guesses.';
    } finally {
      busy = false;
      if (reloadAfterBusy) {
        reloadAfterBusy = false;
        loadPredictions();
      }
    }
  }
  window.loadTournamentPredictions = loadPredictions;

  const submit = document.getElementById('submitPicks');
  if (submit) submit.addEventListener('click', async () => {
    if (!viewer || !draft) return;
    submit.disabled = true;
    const status = document.getElementById('predictionStatus');
    if (status) status.textContent = 'Saving your bracket guesses…';
    try {
      const response = await fetch(API + '/submit', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ picks: draft.rounds })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save your bracket guesses.');
      draftDirty = false;
      if (status) status.textContent = result.message || 'Your bracket guesses are saved.';
      await loadPredictions();
    } catch (error) {
      if (status) status.textContent = error.message || 'Could not save your bracket guesses.';
      renderPredictions();
    }
  });

  const clearPredictions = document.getElementById('clearAllPredictions');
  if (clearPredictions) clearPredictions.addEventListener('click', async () => {
    const signedInName = String(viewer?.name || getCurrentKickUser()?.name || '').trim().replace(/^@/, '').toLowerCase();
    const authorized = window.kickDashboardAuthorized === true || ['jessicaedgar1997', 'danielus25'].includes(signedInName);
    if (!authorized || !getKickSession()) return;
    if (!confirm('Clear the names and games from the Bracket Guesses matchups only? This will NOT change the Tournament tab, its players, results, or payouts. The prediction leaderboard will stay unchanged.')) return;
    clearPredictions.disabled = true;
    try {
      const response = await fetch(API + '/clear-all-picks', { method: 'POST', headers: authHeaders(), body: '{}' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not clear the Bracket Guesses matchups.');
      draft = null;
      draftDirty = false;
      sharedBracket = result.bracket || { _prediction_page_cleared: true, rounds: [], players: [] };
      sharedBracketUpdatedAt = result.updated_at || new Date().toISOString();
      lastSyncFingerprint = '';
      lastLineupFingerprint = lineupFingerprint(sharedBracket);
      const status = document.getElementById('predictionStatus');
      if (status) status.textContent = result.message || 'Bracket Guesses matchups cleared. The Tournament tab was not changed.';
      renderPredictions();
    } catch (error) {
      const status = document.getElementById('predictionStatus');
      if (status) status.textContent = error.message || 'Could not clear saved bracket predictions.';
    } finally {
      clearPredictions.disabled = false;
    }
  });

  const clear = document.getElementById('clearAllPicks');
  if (clear) clear.addEventListener('click', async () => {
    const signedInName = String(viewer?.name || getCurrentKickUser()?.name || '').trim().replace(/^@/, '').toLowerCase();
    const authorized = window.kickDashboardAuthorized === true || ['jessicaedgar1997', 'danielus25'].includes(signedInName);
    if (!authorized || !getKickSession()) return;
    if (!confirm('Clear only the prediction leaderboard and scores? Saved picks in YOUR PREDICTIONS will stay unchanged. The actual tournament bracket and payouts will also stay untouched.')) return;
    clear.disabled = true;
    try {
      const response = await fetch(API + '/clear-all', { method: 'POST', headers: authHeaders(), body: '{}' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not clear bracket guesses.');
      draft = null;
      draftDirty = false;
      const status = document.getElementById('predictionStatus');
      if (status) status.textContent = result.message || 'All guesses cleared.';
      await loadPredictions();
    } catch (error) {
      const status = document.getElementById('predictionStatus');
      if (status) status.textContent = error.message || 'Could not clear bracket guesses.';
    } finally {
      clear.disabled = false;
    }
  });

  const toggle = document.getElementById('toggleGuesses');
  if (toggle) toggle.onclick = async () => {
    if (!window.kickDashboardAuthorized || !getKickSession()) {
      const status = document.getElementById('organizerStatus');
      if (status) status.textContent = 'Sign in with an authorized Kick account to manage bracket guesses.';
      return;
    }
    toggle.disabled = true;
    const next = !settings.enabled;
    const ok = await setPredictionSettings({ enabled: next });
    toggle.disabled = false;
    if (ok) {
      tourneyState.guessesOn = next;
      saveTourneyState(false);
      renderTourney();
      const status = document.getElementById('organizerStatus');
      if (status) status.textContent = next ? 'Bracket guesses are OPEN.' : 'Bracket guesses are CLOSED.';
    }
  };

  const start = document.getElementById('startNextMatch');
  if (start) start.onclick = () => {
    if (!window.kickDashboardAuthorized || !getKickSession()) return;
    for (let ri = 0; ri < tourneyState.rounds.length; ri++) {
      const mi = tourneyState.rounds[ri].findIndex(match =>
        !match.winner && tournamentSlotPlayer(match.a) && tournamentSlotPlayer(match.b)
      );
      if (mi >= 0) {
        tourneyState.activeMatch = { round: ri, match: mi };
        tourneyState.guessesLocked = true;
        saveTourneyState();
        renderTourney();
        setPredictionSettings({ locked: true });
        const summary = document.getElementById('bracketSummary');
        if (summary) summary.textContent = 'Now playing · Round ' + (ri + 1) + ' · Match ' + (mi + 1);
        return;
      }
    }
    const summary = document.getElementById('bracketSummary');
    if (summary) summary.textContent = 'No unplayed matches remain.';
  };

  window.resetTournamentPredictions = async () => {
    if (!window.kickDashboardAuthorized || !getKickSession()) return false;
    await setPredictionSettings({ enabled: true, locked: false });
    // Force an immediate write, including the explicit cleared marker when
    // bracketPlayers is empty, so a refresh cannot restore the old lineup.
    const published = await publishBracket(true);
    if (!published) return false;
    draft = null;
    draftDirty = false;
    await loadPredictions();
    return true;
  };

  // Keep the shared bracket current when a match winner is selected manually.
  if (typeof window.setTournamentWinner === 'function') {
    const originalWinner = window.setTournamentWinner;
    window.setTournamentWinner = function (...args) {
      tourneyState.activeMatch = null;
      tourneyState.guessesLocked = true;
      const result = originalWinner.apply(this, args);
      setPredictionSettings({ locked: true });
      queuePredictionBracketSync();
      return result;
    };
  }

  // Allow the main Kick sign-in flow to repaint organizer-only controls after auth resolves.
  window.refreshTournamentPredictionsUI = renderPredictions;

  // Paint the locally saved tournament bracket immediately so the page never
  // sits on the loading placeholder while the predictions API responds.
  const localRounds = buildDraftRounds();
  if (localRounds.length) draft = { rounds: localRounds };
  renderPredictions();
  renderDanielCurrentMatch();
  loadPredictions();
  const poll = window.setInterval(() => {
    if (document.visibilityState === 'visible') loadPredictions();
  }, 12000);
})();