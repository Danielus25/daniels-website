(() => {
  const API = 'https://kwvbfqqeubisunidtckx.supabase.co/functions/v1/tournament-predictions';
  let settings = { enabled: true, locked: false };
  let sharedBracket = null;
  let draft = null;
  let viewer = null;
  let leaderboard = [];
  let busy = false;
  let syncTimer = null;
  let lastSyncFingerprint = '';

  const authHeaders = () => kickSession
    ? { 'Content-Type': 'application/json', Authorization: 'Bearer ' + kickSession }
    : { 'Content-Type': 'application/json' };

  function bracketPayload() {
    return {
      name: tourneyState.name || 'Tournament',
      limit: Number(tourneyState.limit) || 8,
      players: tourneyState.players || [],
      rounds: tourneyState.rounds || [],
      results: tourneyState.results || [],
      activeMatch: tourneyState.activeMatch || null
    };
  }

  function queuePredictionBracketSync(reset = false) {
    if (!window.kickDashboardAuthorized || !kickSession) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => publishBracket(reset), 450);
  }
  window.queuePredictionBracketSync = queuePredictionBracketSync;

  async function publishBracket(reset = false) {
    if (!window.kickDashboardAuthorized || !kickSession) return false;
    const bracket = bracketPayload();
    const fingerprint = JSON.stringify(bracket);
    if (!reset && fingerprint === lastSyncFingerprint) return true;
    try {
      const response = await fetch(API + '/bracket', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          bracket,
          locked: !!tourneyState.activeMatch || (tourneyState.results || []).length > 0,
          reset_predictions: !!reset
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not sync the tournament bracket.');
      sharedBracket = bracket;
      lastSyncFingerprint = fingerprint;
      return true;
    } catch (error) {
      const status = document.getElementById('predictionStatus');
      if (status) status.textContent = error.message || 'Tournament bracket sync failed.';
      return false;
    }
  }

  async function setPredictionSettings(patch) {
    if (!window.kickDashboardAuthorized || !kickSession) return false;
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
      if (typeof result.locked === 'boolean') settings.locked = result.locked;
      renderPredictions();
      return true;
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
      'Buy-ins: 
    if (!slot) return 'TBD';
    return typeof tournamentSlotDisplay === 'function' ? tournamentSlotDisplay(slot) : String(slot);
  }

  function buildDraftRounds() {
    const first = sharedBracket?.rounds?.[0] || tourneyState.rounds?.[0] || [];
    if (!first.length) return [];
    const old = draft?.rounds || [];
    const rounds = [first.map((match, index) => ({
      a: match.a,
      b: match.b,
      winner: [match.a, match.b].includes(old[0]?.[index]?.winner) ? old[0][index].winner : ''
    }))];

    while (rounds[rounds.length - 1].length > 1) {
      const previous = rounds[rounds.length - 1];
      if (!previous.every(match => match.winner)) break;
      const winners = previous.map(match => match.winner);
      const next = [];
      for (let i = 0; i < winners.length; i += 2) {
        if (!winners[i]) continue;
        if (winners[i + 1]) next.push({ a: winners[i], b: winners[i + 1], winner: '' });
        else next.push({ a: winners[i], b: 'BYE', winner: winners[i] });
      }
      const oldRound = old[rounds.length] || [];
      oldRound.forEach((match, index) => {
        if (next[index] && [next[index].a, next[index].b].includes(match.winner)) next[index].winner = match.winner;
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
    if (!editor || !standings || !status || !submit) return;

    if (clear) clear.hidden = !window.kickDashboardAuthorized;
    standings.innerHTML = '';
    if (!leaderboard.length) {
      standings.innerHTML = '<p class="muted">No predictions submitted yet.</p>';
    } else {
      leaderboard.forEach((entry, index) => {
        const row = document.createElement('div');
        row.className = 'player-row';
        const name = document.createElement('strong');
        name.textContent = (index + 1) + '. ' + entry.username;
        const score = document.createElement('span');
        score.className = 'tool-status';
        score.textContent = entry.points + ' points · ' + entry.correct + ' correct / ' + entry.decided + ' decided';
        row.append(name, score);
        standings.append(row);
      });
    }

    editor.innerHTML = '';
    if (settings.locked) status.textContent = 'The tournament has started. Bracket guesses are locked.';
    else if (!settings.enabled) status.textContent = 'Bracket guesses are currently closed by the organizer.';
    else if (!viewer) status.textContent = 'Sign in with Kick on Daniel’s website to submit your bracket guesses.';
    else status.textContent = 'Choose a winner in every matchup, then save your picks. You can update them until guesses close or the tournament starts.';

    const rounds = buildDraftRounds();
    if (!rounds.length) {
      editor.innerHTML = '<p class="muted">The organizer has not published a tournament bracket yet.</p>';
      submit.disabled = true;
      return;
    }
    if (!draft && viewer && settings.enabled && !settings.locked) draft = { rounds };
    if (!draft) {
      editor.innerHTML = '<p class="muted">Sign in with Kick to make your picks.</p>';
      submit.disabled = true;
      return;
    }
    draft.rounds = rounds;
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
        [match.a, match.b].forEach(slot => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'tool-btn' + (match.winner === slot ? ' primary' : '');
          button.textContent = displayName(slot);
          button.disabled = !viewer || settings.locked || !settings.enabled || slot === 'BYE';
          button.addEventListener('click', () => {
            match.winner = slot;
            draft.rounds = buildDraftRounds();
            renderPredictions();
          });
          row.append(button);
        });
        block.append(row);
      });
      editor.append(block);
    });
    const complete = rounds.length > 0 &&
      rounds[rounds.length - 1].length === 1 &&
      rounds.every(round => round.every(match => !!match.winner));
    submit.disabled = !viewer || settings.locked || !settings.enabled || !complete;
    submit.textContent = settings.locked ? 'PREDICTIONS LOCKED' : (!settings.enabled ? 'GUESSES CLOSED' : 'SAVE MY BRACKET GUESSES');
  }

  async function loadPredictions() {
    if (busy) return;
    busy = true;
    try {
      const response = await fetch(API + '/snapshot', {
        cache: 'no-store',
        headers: kickSession ? { Authorization: 'Bearer ' + kickSession } : {}
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load bracket guesses.');

      settings = { enabled: data.enabled !== false, locked: !!data.locked };
      sharedBracket = data.bracket || null;
      leaderboard = Array.isArray(data.leaderboard) ? data.leaderboard : [];
      let cachedUser = null;
      try { cachedUser = JSON.parse(localStorage.getItem('danielus25_kick_user') || 'null'); } catch {}
      viewer = kickSession && (currentKickUser || cachedUser)
        ? { id: (currentKickUser || cachedUser).user_id, name: (currentKickUser || cachedUser).name }
        : null;

      if (data.viewer?.picks && Array.isArray(data.viewer.picks)) {
        draft = { rounds: data.viewer.picks };
      } else if (!settings.locked && settings.enabled && viewer) {
        draft = { rounds: buildDraftRounds() };
      } else {
        draft = null;
      }

      const hasRemoteBracket = Array.isArray(sharedBracket?.rounds) && sharedBracket.rounds.length > 0;
      const hasLocalBracket = Array.isArray(tourneyState.rounds) && tourneyState.rounds.length > 0;
      if (hasRemoteBracket && (!window.kickDashboardAuthorized || !hasLocalBracket)) {
        tourneyState = { ...tourneyState, ...sharedBracket, guessesOn: settings.enabled };
        try { localStorage.setItem('danielus25_tournament_preview_v2', JSON.stringify(tourneyState)); } catch {}
        if (typeof renderTourney === 'function') renderTourney();
      } else if (window.kickDashboardAuthorized && hasLocalBracket) {
        await publishBracket(false);
      }

      const account = document.getElementById('predictionAccountStatus');
      if (account) account.textContent = viewer
        ? 'Signed in as ' + (viewer.name || 'Kick viewer') + ' · one bracket per Kick account.'
        : 'Sign in with Kick on Daniel’s website to submit your predictions.';
      renderPredictions();
    } catch (error) {
      const status = document.getElementById('predictionStatus');
      if (status) status.textContent = error.message || 'Could not load bracket guesses.';
    } finally {
      busy = false;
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
      if (status) status.textContent = result.message || 'Your bracket guesses are saved.';
      await loadPredictions();
    } catch (error) {
      if (status) status.textContent = error.message || 'Could not save your bracket guesses.';
      renderPredictions();
    }
  });

  const clear = document.getElementById('clearAllPicks');
  if (clear) clear.addEventListener('click', async () => {
    if (!window.kickDashboardAuthorized || !kickSession) return;
    if (!confirm('Clear every submitted bracket guess and reset the prediction leaderboard? The actual tournament bracket and saved payouts will stay untouched.')) return;
    clear.disabled = true;
    try {
      const response = await fetch(API + '/clear-all', { method: 'POST', headers: authHeaders(), body: '{}' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not clear bracket guesses.');
      draft = null;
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
    if (!window.kickDashboardAuthorized || !kickSession) {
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
    if (!window.kickDashboardAuthorized || !kickSession) return;
    for (let ri = 0; ri < tourneyState.rounds.length; ri++) {
      const mi = tourneyState.rounds[ri].findIndex(match =>
        !match.winner && tournamentSlotPlayer(match.a) && tournamentSlotPlayer(match.b)
      );
      if (mi >= 0) {
        tourneyState.activeMatch = { round: ri, match: mi };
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

  const reset = document.getElementById('clearTourney');
  if (reset) {
    const previousReset = reset.onclick;
    reset.onclick = async (...args) => {
      if (typeof previousReset === 'function') await previousReset.apply(reset, args);
      if (window.kickDashboardAuthorized && kickSession) {
        await setPredictionSettings({ enabled: true, locked: false });
        await publishBracket(true);
        draft = null;
        await loadPredictions();
      }
    };
  }

  // Keep the shared bracket current when a match winner is selected manually.
  if (typeof window.setTournamentWinner === 'function') {
    const originalWinner = window.setTournamentWinner;
    window.setTournamentWinner = function (...args) {
      tourneyState.activeMatch = null;
      const result = originalWinner.apply(this, args);
      setPredictionSettings({ locked: true });
      queuePredictionBracketSync();
      return result;
    };
  }

  loadPredictions();
  renderDanielCurrentMatch();
  const poll = window.setInterval(() => {
    if (document.visibilityState === 'visible') loadPredictions();
  }, 12000);
})(); + buyA.toFixed(2) + ' vs 
    if (!slot) return 'TBD';
    return typeof tournamentSlotDisplay === 'function' ? tournamentSlotDisplay(slot) : String(slot);
  }

  function buildDraftRounds() {
    const first = sharedBracket?.rounds?.[0] || tourneyState.rounds?.[0] || [];
    if (!first.length) return [];
    const old = draft?.rounds || [];
    const rounds = [first.map((match, index) => ({
      a: match.a,
      b: match.b,
      winner: [match.a, match.b].includes(old[0]?.[index]?.winner) ? old[0][index].winner : ''
    }))];

    while (rounds[rounds.length - 1].length > 1) {
      const previous = rounds[rounds.length - 1];
      if (!previous.every(match => match.winner)) break;
      const winners = previous.map(match => match.winner);
      const next = [];
      for (let i = 0; i < winners.length; i += 2) {
        if (!winners[i]) continue;
        if (winners[i + 1]) next.push({ a: winners[i], b: winners[i + 1], winner: '' });
        else next.push({ a: winners[i], b: 'BYE', winner: winners[i] });
      }
      const oldRound = old[rounds.length] || [];
      oldRound.forEach((match, index) => {
        if (next[index] && [next[index].a, next[index].b].includes(match.winner)) next[index].winner = match.winner;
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
    if (!editor || !standings || !status || !submit) return;

    if (clear) clear.hidden = !window.kickDashboardAuthorized;
    standings.innerHTML = '';
    if (!leaderboard.length) {
      standings.innerHTML = '<p class="muted">No predictions submitted yet.</p>';
    } else {
      leaderboard.forEach((entry, index) => {
        const row = document.createElement('div');
        row.className = 'player-row';
        const name = document.createElement('strong');
        name.textContent = (index + 1) + '. ' + entry.username;
        const score = document.createElement('span');
        score.className = 'tool-status';
        score.textContent = entry.points + ' points · ' + entry.correct + ' correct / ' + entry.decided + ' decided';
        row.append(name, score);
        standings.append(row);
      });
    }

    editor.innerHTML = '';
    if (settings.locked) status.textContent = 'The tournament has started. Bracket guesses are locked.';
    else if (!settings.enabled) status.textContent = 'Bracket guesses are currently closed by the organizer.';
    else if (!viewer) status.textContent = 'Sign in with Kick on Daniel’s website to submit your bracket guesses.';
    else status.textContent = 'Choose a winner in every matchup, then save your picks. You can update them until guesses close or the tournament starts.';

    const rounds = buildDraftRounds();
    if (!rounds.length) {
      editor.innerHTML = '<p class="muted">The organizer has not published a tournament bracket yet.</p>';
      submit.disabled = true;
      return;
    }
    if (!draft && viewer && settings.enabled && !settings.locked) draft = { rounds };
    if (!draft) {
      editor.innerHTML = '<p class="muted">Sign in with Kick to make your picks.</p>';
      submit.disabled = true;
      return;
    }
    draft.rounds = rounds;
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
        [match.a, match.b].forEach(slot => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'tool-btn' + (match.winner === slot ? ' primary' : '');
          button.textContent = displayName(slot);
          button.disabled = !viewer || settings.locked || !settings.enabled || slot === 'BYE';
          button.addEventListener('click', () => {
            match.winner = slot;
            draft.rounds = buildDraftRounds();
            renderPredictions();
          });
          row.append(button);
        });
        block.append(row);
      });
      editor.append(block);
    });
    const complete = rounds.length > 0 &&
      rounds[rounds.length - 1].length === 1 &&
      rounds.every(round => round.every(match => !!match.winner));
    submit.disabled = !viewer || settings.locked || !settings.enabled || !complete;
    submit.textContent = settings.locked ? 'PREDICTIONS LOCKED' : (!settings.enabled ? 'GUESSES CLOSED' : 'SAVE MY BRACKET GUESSES');
  }

  async function loadPredictions() {
    if (busy) return;
    busy = true;
    try {
      const response = await fetch(API + '/snapshot', {
        cache: 'no-store',
        headers: kickSession ? { Authorization: 'Bearer ' + kickSession } : {}
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load bracket guesses.');

      settings = { enabled: data.enabled !== false, locked: !!data.locked };
      sharedBracket = data.bracket || null;
      leaderboard = Array.isArray(data.leaderboard) ? data.leaderboard : [];
      let cachedUser = null;
      try { cachedUser = JSON.parse(localStorage.getItem('danielus25_kick_user') || 'null'); } catch {}
      viewer = kickSession && (currentKickUser || cachedUser)
        ? { id: (currentKickUser || cachedUser).user_id, name: (currentKickUser || cachedUser).name }
        : null;

      if (data.viewer?.picks && Array.isArray(data.viewer.picks)) {
        draft = { rounds: data.viewer.picks };
      } else if (!settings.locked && settings.enabled && viewer) {
        draft = { rounds: buildDraftRounds() };
      } else {
        draft = null;
      }

      const hasRemoteBracket = Array.isArray(sharedBracket?.rounds) && sharedBracket.rounds.length > 0;
      const hasLocalBracket = Array.isArray(tourneyState.rounds) && tourneyState.rounds.length > 0;
      if (hasRemoteBracket && (!window.kickDashboardAuthorized || !hasLocalBracket)) {
        tourneyState = { ...tourneyState, ...sharedBracket, guessesOn: settings.enabled };
        try { localStorage.setItem('danielus25_tournament_preview_v2', JSON.stringify(tourneyState)); } catch {}
        if (typeof renderTourney === 'function') renderTourney();
      } else if (window.kickDashboardAuthorized && hasLocalBracket) {
        await publishBracket(false);
      }

      const account = document.getElementById('predictionAccountStatus');
      if (account) account.textContent = viewer
        ? 'Signed in as ' + (viewer.name || 'Kick viewer') + ' · one bracket per Kick account.'
        : 'Sign in with Kick on Daniel’s website to submit your predictions.';
      renderPredictions();
    } catch (error) {
      const status = document.getElementById('predictionStatus');
      if (status) status.textContent = error.message || 'Could not load bracket guesses.';
    } finally {
      busy = false;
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
      if (status) status.textContent = result.message || 'Your bracket guesses are saved.';
      await loadPredictions();
    } catch (error) {
      if (status) status.textContent = error.message || 'Could not save your bracket guesses.';
      renderPredictions();
    }
  });

  const clear = document.getElementById('clearAllPicks');
  if (clear) clear.addEventListener('click', async () => {
    if (!window.kickDashboardAuthorized || !kickSession) return;
    if (!confirm('Clear every submitted bracket guess and reset the prediction leaderboard? The actual tournament bracket and saved payouts will stay untouched.')) return;
    clear.disabled = true;
    try {
      const response = await fetch(API + '/clear-all', { method: 'POST', headers: authHeaders(), body: '{}' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not clear bracket guesses.');
      draft = null;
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
    if (!window.kickDashboardAuthorized || !kickSession) {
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
    if (!window.kickDashboardAuthorized || !kickSession) return;
    for (let ri = 0; ri < tourneyState.rounds.length; ri++) {
      const mi = tourneyState.rounds[ri].findIndex(match =>
        !match.winner && tournamentSlotPlayer(match.a) && tournamentSlotPlayer(match.b)
      );
      if (mi >= 0) {
        tourneyState.activeMatch = { round: ri, match: mi };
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

  const reset = document.getElementById('clearTourney');
  if (reset) {
    const previousReset = reset.onclick;
    reset.onclick = async (...args) => {
      if (typeof previousReset === 'function') await previousReset.apply(reset, args);
      if (window.kickDashboardAuthorized && kickSession) {
        await setPredictionSettings({ enabled: true, locked: false });
        await publishBracket(true);
        draft = null;
        await loadPredictions();
      }
    };
  }

  // Keep the shared bracket current when a match winner is selected manually.
  if (typeof window.setTournamentWinner === 'function') {
    const originalWinner = window.setTournamentWinner;
    window.setTournamentWinner = function (...args) {
      const result = originalWinner.apply(this, args);
      setPredictionSettings({ locked: true });
      queuePredictionBracketSync();
      return result;
    };
  }

  loadPredictions();
  const poll = window.setInterval(() => {
    if (document.visibilityState === 'visible') loadPredictions();
  }, 12000);
})(); + buyB.toFixed(2) + ' · Payouts: ' +
      (payA === null ? '—' : '
    if (!slot) return 'TBD';
    return typeof tournamentSlotDisplay === 'function' ? tournamentSlotDisplay(slot) : String(slot);
  }

  function buildDraftRounds() {
    const first = sharedBracket?.rounds?.[0] || tourneyState.rounds?.[0] || [];
    if (!first.length) return [];
    const old = draft?.rounds || [];
    const rounds = [first.map((match, index) => ({
      a: match.a,
      b: match.b,
      winner: [match.a, match.b].includes(old[0]?.[index]?.winner) ? old[0][index].winner : ''
    }))];

    while (rounds[rounds.length - 1].length > 1) {
      const previous = rounds[rounds.length - 1];
      if (!previous.every(match => match.winner)) break;
      const winners = previous.map(match => match.winner);
      const next = [];
      for (let i = 0; i < winners.length; i += 2) {
        if (!winners[i]) continue;
        if (winners[i + 1]) next.push({ a: winners[i], b: winners[i + 1], winner: '' });
        else next.push({ a: winners[i], b: 'BYE', winner: winners[i] });
      }
      const oldRound = old[rounds.length] || [];
      oldRound.forEach((match, index) => {
        if (next[index] && [next[index].a, next[index].b].includes(match.winner)) next[index].winner = match.winner;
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
    if (!editor || !standings || !status || !submit) return;

    if (clear) clear.hidden = !window.kickDashboardAuthorized;
    standings.innerHTML = '';
    if (!leaderboard.length) {
      standings.innerHTML = '<p class="muted">No predictions submitted yet.</p>';
    } else {
      leaderboard.forEach((entry, index) => {
        const row = document.createElement('div');
        row.className = 'player-row';
        const name = document.createElement('strong');
        name.textContent = (index + 1) + '. ' + entry.username;
        const score = document.createElement('span');
        score.className = 'tool-status';
        score.textContent = entry.points + ' points · ' + entry.correct + ' correct / ' + entry.decided + ' decided';
        row.append(name, score);
        standings.append(row);
      });
    }

    editor.innerHTML = '';
    if (settings.locked) status.textContent = 'The tournament has started. Bracket guesses are locked.';
    else if (!settings.enabled) status.textContent = 'Bracket guesses are currently closed by the organizer.';
    else if (!viewer) status.textContent = 'Sign in with Kick on Daniel’s website to submit your bracket guesses.';
    else status.textContent = 'Choose a winner in every matchup, then save your picks. You can update them until guesses close or the tournament starts.';

    const rounds = buildDraftRounds();
    if (!rounds.length) {
      editor.innerHTML = '<p class="muted">The organizer has not published a tournament bracket yet.</p>';
      submit.disabled = true;
      return;
    }
    if (!draft && viewer && settings.enabled && !settings.locked) draft = { rounds };
    if (!draft) {
      editor.innerHTML = '<p class="muted">Sign in with Kick to make your picks.</p>';
      submit.disabled = true;
      return;
    }
    draft.rounds = rounds;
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
        [match.a, match.b].forEach(slot => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'tool-btn' + (match.winner === slot ? ' primary' : '');
          button.textContent = displayName(slot);
          button.disabled = !viewer || settings.locked || !settings.enabled || slot === 'BYE';
          button.addEventListener('click', () => {
            match.winner = slot;
            draft.rounds = buildDraftRounds();
            renderPredictions();
          });
          row.append(button);
        });
        block.append(row);
      });
      editor.append(block);
    });
    const complete = rounds.length > 0 &&
      rounds[rounds.length - 1].length === 1 &&
      rounds.every(round => round.every(match => !!match.winner));
    submit.disabled = !viewer || settings.locked || !settings.enabled || !complete;
    submit.textContent = settings.locked ? 'PREDICTIONS LOCKED' : (!settings.enabled ? 'GUESSES CLOSED' : 'SAVE MY BRACKET GUESSES');
  }

  async function loadPredictions() {
    if (busy) return;
    busy = true;
    try {
      const response = await fetch(API + '/snapshot', {
        cache: 'no-store',
        headers: kickSession ? { Authorization: 'Bearer ' + kickSession } : {}
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load bracket guesses.');

      settings = { enabled: data.enabled !== false, locked: !!data.locked };
      sharedBracket = data.bracket || null;
      leaderboard = Array.isArray(data.leaderboard) ? data.leaderboard : [];
      let cachedUser = null;
      try { cachedUser = JSON.parse(localStorage.getItem('danielus25_kick_user') || 'null'); } catch {}
      viewer = kickSession && (currentKickUser || cachedUser)
        ? { id: (currentKickUser || cachedUser).user_id, name: (currentKickUser || cachedUser).name }
        : null;

      if (data.viewer?.picks && Array.isArray(data.viewer.picks)) {
        draft = { rounds: data.viewer.picks };
      } else if (!settings.locked && settings.enabled && viewer) {
        draft = { rounds: buildDraftRounds() };
      } else {
        draft = null;
      }

      const hasRemoteBracket = Array.isArray(sharedBracket?.rounds) && sharedBracket.rounds.length > 0;
      const hasLocalBracket = Array.isArray(tourneyState.rounds) && tourneyState.rounds.length > 0;
      if (hasRemoteBracket && (!window.kickDashboardAuthorized || !hasLocalBracket)) {
        tourneyState = { ...tourneyState, ...sharedBracket, guessesOn: settings.enabled };
        try { localStorage.setItem('danielus25_tournament_preview_v2', JSON.stringify(tourneyState)); } catch {}
        if (typeof renderTourney === 'function') renderTourney();
      } else if (window.kickDashboardAuthorized && hasLocalBracket) {
        await publishBracket(false);
      }

      const account = document.getElementById('predictionAccountStatus');
      if (account) account.textContent = viewer
        ? 'Signed in as ' + (viewer.name || 'Kick viewer') + ' · one bracket per Kick account.'
        : 'Sign in with Kick on Daniel’s website to submit your predictions.';
      renderPredictions();
    } catch (error) {
      const status = document.getElementById('predictionStatus');
      if (status) status.textContent = error.message || 'Could not load bracket guesses.';
    } finally {
      busy = false;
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
      if (status) status.textContent = result.message || 'Your bracket guesses are saved.';
      await loadPredictions();
    } catch (error) {
      if (status) status.textContent = error.message || 'Could not save your bracket guesses.';
      renderPredictions();
    }
  });

  const clear = document.getElementById('clearAllPicks');
  if (clear) clear.addEventListener('click', async () => {
    if (!window.kickDashboardAuthorized || !kickSession) return;
    if (!confirm('Clear every submitted bracket guess and reset the prediction leaderboard? The actual tournament bracket and saved payouts will stay untouched.')) return;
    clear.disabled = true;
    try {
      const response = await fetch(API + '/clear-all', { method: 'POST', headers: authHeaders(), body: '{}' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not clear bracket guesses.');
      draft = null;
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
    if (!window.kickDashboardAuthorized || !kickSession) {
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
    if (!window.kickDashboardAuthorized || !kickSession) return;
    for (let ri = 0; ri < tourneyState.rounds.length; ri++) {
      const mi = tourneyState.rounds[ri].findIndex(match =>
        !match.winner && tournamentSlotPlayer(match.a) && tournamentSlotPlayer(match.b)
      );
      if (mi >= 0) {
        tourneyState.activeMatch = { round: ri, match: mi };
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

  const reset = document.getElementById('clearTourney');
  if (reset) {
    const previousReset = reset.onclick;
    reset.onclick = async (...args) => {
      if (typeof previousReset === 'function') await previousReset.apply(reset, args);
      if (window.kickDashboardAuthorized && kickSession) {
        await setPredictionSettings({ enabled: true, locked: false });
        await publishBracket(true);
        draft = null;
        await loadPredictions();
      }
    };
  }

  // Keep the shared bracket current when a match winner is selected manually.
  if (typeof window.setTournamentWinner === 'function') {
    const originalWinner = window.setTournamentWinner;
    window.setTournamentWinner = function (...args) {
      const result = originalWinner.apply(this, args);
      setPredictionSettings({ locked: true });
      queuePredictionBracketSync();
      return result;
    };
  }

  loadPredictions();
  const poll = window.setInterval(() => {
    if (document.visibilityState === 'visible') loadPredictions();
  }, 12000);
})(); + payA.toFixed(2)) + ' vs ' + (payB === null ? '—' : '
    if (!slot) return 'TBD';
    return typeof tournamentSlotDisplay === 'function' ? tournamentSlotDisplay(slot) : String(slot);
  }

  function buildDraftRounds() {
    const first = sharedBracket?.rounds?.[0] || tourneyState.rounds?.[0] || [];
    if (!first.length) return [];
    const old = draft?.rounds || [];
    const rounds = [first.map((match, index) => ({
      a: match.a,
      b: match.b,
      winner: [match.a, match.b].includes(old[0]?.[index]?.winner) ? old[0][index].winner : ''
    }))];

    while (rounds[rounds.length - 1].length > 1) {
      const previous = rounds[rounds.length - 1];
      if (!previous.every(match => match.winner)) break;
      const winners = previous.map(match => match.winner);
      const next = [];
      for (let i = 0; i < winners.length; i += 2) {
        if (!winners[i]) continue;
        if (winners[i + 1]) next.push({ a: winners[i], b: winners[i + 1], winner: '' });
        else next.push({ a: winners[i], b: 'BYE', winner: winners[i] });
      }
      const oldRound = old[rounds.length] || [];
      oldRound.forEach((match, index) => {
        if (next[index] && [next[index].a, next[index].b].includes(match.winner)) next[index].winner = match.winner;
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
    if (!editor || !standings || !status || !submit) return;

    if (clear) clear.hidden = !window.kickDashboardAuthorized;
    standings.innerHTML = '';
    if (!leaderboard.length) {
      standings.innerHTML = '<p class="muted">No predictions submitted yet.</p>';
    } else {
      leaderboard.forEach((entry, index) => {
        const row = document.createElement('div');
        row.className = 'player-row';
        const name = document.createElement('strong');
        name.textContent = (index + 1) + '. ' + entry.username;
        const score = document.createElement('span');
        score.className = 'tool-status';
        score.textContent = entry.points + ' points · ' + entry.correct + ' correct / ' + entry.decided + ' decided';
        row.append(name, score);
        standings.append(row);
      });
    }

    editor.innerHTML = '';
    if (settings.locked) status.textContent = 'The tournament has started. Bracket guesses are locked.';
    else if (!settings.enabled) status.textContent = 'Bracket guesses are currently closed by the organizer.';
    else if (!viewer) status.textContent = 'Sign in with Kick on Daniel’s website to submit your bracket guesses.';
    else status.textContent = 'Choose a winner in every matchup, then save your picks. You can update them until guesses close or the tournament starts.';

    const rounds = buildDraftRounds();
    if (!rounds.length) {
      editor.innerHTML = '<p class="muted">The organizer has not published a tournament bracket yet.</p>';
      submit.disabled = true;
      return;
    }
    if (!draft && viewer && settings.enabled && !settings.locked) draft = { rounds };
    if (!draft) {
      editor.innerHTML = '<p class="muted">Sign in with Kick to make your picks.</p>';
      submit.disabled = true;
      return;
    }
    draft.rounds = rounds;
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
        [match.a, match.b].forEach(slot => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'tool-btn' + (match.winner === slot ? ' primary' : '');
          button.textContent = displayName(slot);
          button.disabled = !viewer || settings.locked || !settings.enabled || slot === 'BYE';
          button.addEventListener('click', () => {
            match.winner = slot;
            draft.rounds = buildDraftRounds();
            renderPredictions();
          });
          row.append(button);
        });
        block.append(row);
      });
      editor.append(block);
    });
    const complete = rounds.length > 0 &&
      rounds[rounds.length - 1].length === 1 &&
      rounds.every(round => round.every(match => !!match.winner));
    submit.disabled = !viewer || settings.locked || !settings.enabled || !complete;
    submit.textContent = settings.locked ? 'PREDICTIONS LOCKED' : (!settings.enabled ? 'GUESSES CLOSED' : 'SAVE MY BRACKET GUESSES');
  }

  async function loadPredictions() {
    if (busy) return;
    busy = true;
    try {
      const response = await fetch(API + '/snapshot', {
        cache: 'no-store',
        headers: kickSession ? { Authorization: 'Bearer ' + kickSession } : {}
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load bracket guesses.');

      settings = { enabled: data.enabled !== false, locked: !!data.locked };
      sharedBracket = data.bracket || null;
      leaderboard = Array.isArray(data.leaderboard) ? data.leaderboard : [];
      let cachedUser = null;
      try { cachedUser = JSON.parse(localStorage.getItem('danielus25_kick_user') || 'null'); } catch {}
      viewer = kickSession && (currentKickUser || cachedUser)
        ? { id: (currentKickUser || cachedUser).user_id, name: (currentKickUser || cachedUser).name }
        : null;

      if (data.viewer?.picks && Array.isArray(data.viewer.picks)) {
        draft = { rounds: data.viewer.picks };
      } else if (!settings.locked && settings.enabled && viewer) {
        draft = { rounds: buildDraftRounds() };
      } else {
        draft = null;
      }

      const hasRemoteBracket = Array.isArray(sharedBracket?.rounds) && sharedBracket.rounds.length > 0;
      const hasLocalBracket = Array.isArray(tourneyState.rounds) && tourneyState.rounds.length > 0;
      if (hasRemoteBracket && (!window.kickDashboardAuthorized || !hasLocalBracket)) {
        tourneyState = { ...tourneyState, ...sharedBracket, guessesOn: settings.enabled };
        try { localStorage.setItem('danielus25_tournament_preview_v2', JSON.stringify(tourneyState)); } catch {}
        if (typeof renderTourney === 'function') renderTourney();
      } else if (window.kickDashboardAuthorized && hasLocalBracket) {
        await publishBracket(false);
      }

      const account = document.getElementById('predictionAccountStatus');
      if (account) account.textContent = viewer
        ? 'Signed in as ' + (viewer.name || 'Kick viewer') + ' · one bracket per Kick account.'
        : 'Sign in with Kick on Daniel’s website to submit your predictions.';
      renderPredictions();
    } catch (error) {
      const status = document.getElementById('predictionStatus');
      if (status) status.textContent = error.message || 'Could not load bracket guesses.';
    } finally {
      busy = false;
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
      if (status) status.textContent = result.message || 'Your bracket guesses are saved.';
      await loadPredictions();
    } catch (error) {
      if (status) status.textContent = error.message || 'Could not save your bracket guesses.';
      renderPredictions();
    }
  });

  const clear = document.getElementById('clearAllPicks');
  if (clear) clear.addEventListener('click', async () => {
    if (!window.kickDashboardAuthorized || !kickSession) return;
    if (!confirm('Clear every submitted bracket guess and reset the prediction leaderboard? The actual tournament bracket and saved payouts will stay untouched.')) return;
    clear.disabled = true;
    try {
      const response = await fetch(API + '/clear-all', { method: 'POST', headers: authHeaders(), body: '{}' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not clear bracket guesses.');
      draft = null;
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
    if (!window.kickDashboardAuthorized || !kickSession) {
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
    if (!window.kickDashboardAuthorized || !kickSession) return;
    for (let ri = 0; ri < tourneyState.rounds.length; ri++) {
      const mi = tourneyState.rounds[ri].findIndex(match =>
        !match.winner && tournamentSlotPlayer(match.a) && tournamentSlotPlayer(match.b)
      );
      if (mi >= 0) {
        tourneyState.activeMatch = { round: ri, match: mi };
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

  const reset = document.getElementById('clearTourney');
  if (reset) {
    const previousReset = reset.onclick;
    reset.onclick = async (...args) => {
      if (typeof previousReset === 'function') await previousReset.apply(reset, args);
      if (window.kickDashboardAuthorized && kickSession) {
        await setPredictionSettings({ enabled: true, locked: false });
        await publishBracket(true);
        draft = null;
        await loadPredictions();
      }
    };
  }

  // Keep the shared bracket current when a match winner is selected manually.
  if (typeof window.setTournamentWinner === 'function') {
    const originalWinner = window.setTournamentWinner;
    window.setTournamentWinner = function (...args) {
      const result = originalWinner.apply(this, args);
      setPredictionSettings({ locked: true });
      queuePredictionBracketSync();
      return result;
    };
  }

  loadPredictions();
  const poll = window.setInterval(() => {
    if (document.visibilityState === 'visible') loadPredictions();
  }, 12000);
})(); + payB.toFixed(2)) +
      '<br><strong style="color:#ffbf83">X: ' + xA + ' vs ' + xB + '</strong>';
    panel.hidden = false;
  }
  window.renderDanielCurrentMatch = renderDanielCurrentMatch;

  function displayName(slot) {
    if (!slot) return 'TBD';
    return typeof tournamentSlotDisplay === 'function' ? tournamentSlotDisplay(slot) : String(slot);
  }

  function buildDraftRounds() {
    const first = sharedBracket?.rounds?.[0] || tourneyState.rounds?.[0] || [];
    if (!first.length) return [];
    const old = draft?.rounds || [];
    const rounds = [first.map((match, index) => ({
      a: match.a,
      b: match.b,
      winner: [match.a, match.b].includes(old[0]?.[index]?.winner) ? old[0][index].winner : ''
    }))];

    while (rounds[rounds.length - 1].length > 1) {
      const previous = rounds[rounds.length - 1];
      if (!previous.every(match => match.winner)) break;
      const winners = previous.map(match => match.winner);
      const next = [];
      for (let i = 0; i < winners.length; i += 2) {
        if (!winners[i]) continue;
        if (winners[i + 1]) next.push({ a: winners[i], b: winners[i + 1], winner: '' });
        else next.push({ a: winners[i], b: 'BYE', winner: winners[i] });
      }
      const oldRound = old[rounds.length] || [];
      oldRound.forEach((match, index) => {
        if (next[index] && [next[index].a, next[index].b].includes(match.winner)) next[index].winner = match.winner;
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
    if (!editor || !standings || !status || !submit) return;

    if (clear) clear.hidden = !window.kickDashboardAuthorized;
    standings.innerHTML = '';
    if (!leaderboard.length) {
      standings.innerHTML = '<p class="muted">No predictions submitted yet.</p>';
    } else {
      leaderboard.forEach((entry, index) => {
        const row = document.createElement('div');
        row.className = 'player-row';
        const name = document.createElement('strong');
        name.textContent = (index + 1) + '. ' + entry.username;
        const score = document.createElement('span');
        score.className = 'tool-status';
        score.textContent = entry.points + ' points · ' + entry.correct + ' correct / ' + entry.decided + ' decided';
        row.append(name, score);
        standings.append(row);
      });
    }

    editor.innerHTML = '';
    if (settings.locked) status.textContent = 'The tournament has started. Bracket guesses are locked.';
    else if (!settings.enabled) status.textContent = 'Bracket guesses are currently closed by the organizer.';
    else if (!viewer) status.textContent = 'Sign in with Kick on Daniel’s website to submit your bracket guesses.';
    else status.textContent = 'Choose a winner in every matchup, then save your picks. You can update them until guesses close or the tournament starts.';

    const rounds = buildDraftRounds();
    if (!rounds.length) {
      editor.innerHTML = '<p class="muted">The organizer has not published a tournament bracket yet.</p>';
      submit.disabled = true;
      return;
    }
    if (!draft && viewer && settings.enabled && !settings.locked) draft = { rounds };
    if (!draft) {
      editor.innerHTML = '<p class="muted">Sign in with Kick to make your picks.</p>';
      submit.disabled = true;
      return;
    }
    draft.rounds = rounds;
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
        [match.a, match.b].forEach(slot => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'tool-btn' + (match.winner === slot ? ' primary' : '');
          button.textContent = displayName(slot);
          button.disabled = !viewer || settings.locked || !settings.enabled || slot === 'BYE';
          button.addEventListener('click', () => {
            match.winner = slot;
            draft.rounds = buildDraftRounds();
            renderPredictions();
          });
          row.append(button);
        });
        block.append(row);
      });
      editor.append(block);
    });
    const complete = rounds.length > 0 &&
      rounds[rounds.length - 1].length === 1 &&
      rounds.every(round => round.every(match => !!match.winner));
    submit.disabled = !viewer || settings.locked || !settings.enabled || !complete;
    submit.textContent = settings.locked ? 'PREDICTIONS LOCKED' : (!settings.enabled ? 'GUESSES CLOSED' : 'SAVE MY BRACKET GUESSES');
  }

  async function loadPredictions() {
    if (busy) return;
    busy = true;
    try {
      const response = await fetch(API + '/snapshot', {
        cache: 'no-store',
        headers: kickSession ? { Authorization: 'Bearer ' + kickSession } : {}
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load bracket guesses.');

      settings = { enabled: data.enabled !== false, locked: !!data.locked };
      sharedBracket = data.bracket || null;
      leaderboard = Array.isArray(data.leaderboard) ? data.leaderboard : [];
      let cachedUser = null;
      try { cachedUser = JSON.parse(localStorage.getItem('danielus25_kick_user') || 'null'); } catch {}
      viewer = kickSession && (currentKickUser || cachedUser)
        ? { id: (currentKickUser || cachedUser).user_id, name: (currentKickUser || cachedUser).name }
        : null;

      if (data.viewer?.picks && Array.isArray(data.viewer.picks)) {
        draft = { rounds: data.viewer.picks };
      } else if (!settings.locked && settings.enabled && viewer) {
        draft = { rounds: buildDraftRounds() };
      } else {
        draft = null;
      }

      const hasRemoteBracket = Array.isArray(sharedBracket?.rounds) && sharedBracket.rounds.length > 0;
      const hasLocalBracket = Array.isArray(tourneyState.rounds) && tourneyState.rounds.length > 0;
      if (hasRemoteBracket && (!window.kickDashboardAuthorized || !hasLocalBracket)) {
        tourneyState = { ...tourneyState, ...sharedBracket, guessesOn: settings.enabled };
        try { localStorage.setItem('danielus25_tournament_preview_v2', JSON.stringify(tourneyState)); } catch {}
        if (typeof renderTourney === 'function') renderTourney();
      } else if (window.kickDashboardAuthorized && hasLocalBracket) {
        await publishBracket(false);
      }

      const account = document.getElementById('predictionAccountStatus');
      if (account) account.textContent = viewer
        ? 'Signed in as ' + (viewer.name || 'Kick viewer') + ' · one bracket per Kick account.'
        : 'Sign in with Kick on Daniel’s website to submit your predictions.';
      renderPredictions();
    } catch (error) {
      const status = document.getElementById('predictionStatus');
      if (status) status.textContent = error.message || 'Could not load bracket guesses.';
    } finally {
      busy = false;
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
      if (status) status.textContent = result.message || 'Your bracket guesses are saved.';
      await loadPredictions();
    } catch (error) {
      if (status) status.textContent = error.message || 'Could not save your bracket guesses.';
      renderPredictions();
    }
  });

  const clear = document.getElementById('clearAllPicks');
  if (clear) clear.addEventListener('click', async () => {
    if (!window.kickDashboardAuthorized || !kickSession) return;
    if (!confirm('Clear every submitted bracket guess and reset the prediction leaderboard? The actual tournament bracket and saved payouts will stay untouched.')) return;
    clear.disabled = true;
    try {
      const response = await fetch(API + '/clear-all', { method: 'POST', headers: authHeaders(), body: '{}' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not clear bracket guesses.');
      draft = null;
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
    if (!window.kickDashboardAuthorized || !kickSession) {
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
    if (!window.kickDashboardAuthorized || !kickSession) return;
    for (let ri = 0; ri < tourneyState.rounds.length; ri++) {
      const mi = tourneyState.rounds[ri].findIndex(match =>
        !match.winner && tournamentSlotPlayer(match.a) && tournamentSlotPlayer(match.b)
      );
      if (mi >= 0) {
        tourneyState.activeMatch = { round: ri, match: mi };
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

  const reset = document.getElementById('clearTourney');
  if (reset) {
    const previousReset = reset.onclick;
    reset.onclick = async (...args) => {
      if (typeof previousReset === 'function') await previousReset.apply(reset, args);
      if (window.kickDashboardAuthorized && kickSession) {
        await setPredictionSettings({ enabled: true, locked: false });
        await publishBracket(true);
        draft = null;
        await loadPredictions();
      }
    };
  }

  // Keep the shared bracket current when a match winner is selected manually.
  if (typeof window.setTournamentWinner === 'function') {
    const originalWinner = window.setTournamentWinner;
    window.setTournamentWinner = function (...args) {
      const result = originalWinner.apply(this, args);
      setPredictionSettings({ locked: true });
      queuePredictionBracketSync();
      return result;
    };
  }

  loadPredictions();
  const poll = window.setInterval(() => {
    if (document.visibilityState === 'visible') loadPredictions();
  }, 12000);
})();