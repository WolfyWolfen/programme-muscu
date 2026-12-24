// js/workout.js

let sessionTimerInterval = null;
let sessionStartTime = null;
let sessionAccumulatedMs = 0;

/**
 * Calcule le temps total écoulé de la séance en secondes (en tenant compte des pauses).
 * @returns {number} Durée écoulée en secondes
 */
function getSessionElapsedSec() {
    let totalMs = sessionAccumulatedMs;
    if (sessionStartTime) {
        totalMs += (Date.now() - sessionStartTime);
    }
    return Math.floor(totalMs / 1000);
}

/**
 * Réinitialise complètement le chronomètre global de la séance.
 */
function resetSessionTimer() {
    clearInterval(sessionTimerInterval);
    sessionTimerInterval = null;
    sessionStartTime = null;
    sessionAccumulatedMs = 0;
}

/**
 * Lance (ou relance) le chronomètre global de la séance.
 */
function startSessionTimer() {
    if (sessionTimerInterval) return;
    sessionStartTime = Date.now();
    clearInterval(sessionTimerInterval);
    sessionTimerInterval = setInterval(() => {
        const display = document.getElementById('session-timer-display');
        if (!display) { clearInterval(sessionTimerInterval); sessionTimerInterval = null; return; }
        display.textContent = formatDuration(getSessionElapsedSec());
    }, 1000);
    const display = document.getElementById('session-timer-display');
    if (display) display.textContent = formatDuration(getSessionElapsedSec());
    const startBtn = document.getElementById('session-start-btn');
    if (startBtn) startBtn.textContent = '⏸';
}

/**
 * Arrête le chronomètre global de la séance et renvoie la durée finale.
 * @returns {number} La durée totale écoulée en secondes
 */
function stopSessionTimer() {
    const duration = getSessionElapsedSec();
    resetSessionTimer();
    return duration;
}

/**
 * Bascule l'état (Play/Pause) du chronomètre global de la séance.
 */
window.toggleSessionTimer = function () {
    const startBtn = document.getElementById('session-start-btn');
    if (sessionTimerInterval) {
        clearInterval(sessionTimerInterval);
        sessionTimerInterval = null;
        if (sessionStartTime) {
            sessionAccumulatedMs += (Date.now() - sessionStartTime);
            sessionStartTime = null;
        }
        if (startBtn) startBtn.textContent = '▶';
    } else {
        startSessionTimer();
        if (startBtn) startBtn.textContent = '⏸';
    }
};

let lastSessionRefData = {};

/**
 * Met à jour la barre de progression globale de la séance en cours.
 */
function updateWorkoutProgress() {
    let total = 0;
    let done = 0;
    Object.values(currentWorkoutData).forEach(sets => {
        sets.forEach(s => {
            total++;
            if (s.checked) done++;
        });
    });
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    const fill = document.getElementById('workout-progress-fill');
    const txt = document.getElementById('workout-progress-text');
    if (fill) fill.style.width = `${pct}%`;
    if (txt) txt.textContent = `${done} / ${total} séries (${pct}%)`;
}

/**
 * Initialise les séries par défaut pour un exercice donné (brouillon > dernières perfs/réf > séries vides).
 * @param {Object} ex - L'exercice ({ id, name, sets, rest })
 * @param {string} dayId - L'ID de la journée courante
 * @param {Object} [dayDraft={}] - Brouillon existant pour la journée
 * @returns {Array} Le tableau de séries initialisé
 */
function initSetsForExercise(ex, dayId, dayDraft = {}) {
    const targetSets = ex.sets ?? 3;
    const prevSets = getLastPerformedSets(ex.id, dayId);
    lastSessionRefData[ex.id] = prevSets;

    let defaultSets = [];
    if (dayDraft && Array.isArray(dayDraft[ex.id]) && dayDraft[ex.id].length > 0) {
        defaultSets = dayDraft[ex.id].map(s => ({ ...s }));
    } else if (prevSets && prevSets.length > 0) {
        defaultSets = prevSets.map(s => ({ kg: s.kg || '', reps: s.reps || '', checked: false }));
    }

    while (defaultSets.length < targetSets) {
        const last = defaultSets[defaultSets.length - 1];
        defaultSets.push({ kg: last?.kg || '', reps: last?.reps || '', checked: false });
    }
    return defaultSets;
}

/**
 * Retourne les métadonnées d'affichage superset d'un créneau donné dans la séance active.
 * @param {number} slotIdx - L'index du créneau dans activeSessionExercises
 * @returns {{inSuperset: boolean, subLabel: string|null, groupId: string|null, groupLabel: string|null, groupRest: number|null}}
 */
function getSlotRenderInfo(slotIdx) {
    const blocks = groupExercisesForRender(activeSessionExercises);
    for (const block of blocks) {
        if (block.type === 'superset') {
            const match = block.items.find(i => i.slotIdx === slotIdx);
            if (match) {
                return {
                    inSuperset: true,
                    subLabel: match.subLabel,
                    groupId: block.groupId,
                    groupLabel: block.label,
                    groupRest: block.groupRest
                };
            }
        }
    }
    return { inSuperset: false, subLabel: null, groupId: null, groupLabel: null, groupRest: null };
}

/**
 * Met à jour l'état visuel (badge Terminé & bordure) d'un bloc superset.
 * @param {string} groupId - L'ID du groupe de superset
 */
function updateSupersetGroupStatus(groupId) {
    if (!groupId) return;
    const members = activeSessionExercises.filter(s => s.supersetGroup === groupId);
    if (members.length < 2) return;
    const allDone = members.every(m => {
        const sets = currentWorkoutData[m.id] || [];
        return sets.length > 0 && sets.every(s => s.checked);
    });
    const groupCard = document.getElementById(`superset-group-${groupId}`);
    const doneBadge = document.getElementById(`ss-done-badge-${groupId}`);
    if (groupCard) groupCard.classList.toggle('superset-completed', allDone);
    if (doneBadge) doneBadge.classList.toggle('hidden', !allDone);
}

/**
 * Construit ou met à jour sur place la carte HTML d'un créneau d'exercice pendant la séance.
 * @param {number} slotIdx - L'index du créneau dans activeSessionExercises
 * @param {Object} [options={}] - Options ({ animate: boolean, inSuperset: boolean, subLabel: string|null })
 * @returns {HTMLElement|null} L'élément DOM de la carte
 */
function createOrUpdateExerciseCard(slotIdx, options = {}) {
    const slot = activeSessionExercises[slotIdx];
    if (!slot) return null;

    const exNotes = getExerciseNotes();
    const best = getHistoricalBest(slot.id);
    const noteVal = exNotes[slot.id] || '';
    const safeExId = escapeJSAttr(slot.id);
    const inSuperset = !!options.inSuperset;
    const subLabel = options.subLabel || null;
    const swapSvg = '<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"></polyline><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><polyline points="7 23 3 19 7 15"></polyline><path d="M21 13v2a4 4 0 0 1-4 4H3"></path></svg>';

    const existingCard = document.getElementById(`workout-slot-${slotIdx}`);
    const card = existingCard || document.createElement('div');
    card.id = `workout-slot-${slotIdx}`;
    card.dataset.exId = slot.id;
    card.className = `exercise-card${inSuperset ? ' superset-member-card' : ''}${options.animate ? ' stagger-item' : ''}${slot.isSwapped ? ' exercise-swapped' : ''}`;
    if (options.animate) {
        card.style.animationDelay = `${slotIdx * 50}ms`;
    } else {
        card.style.animationDelay = '';
    }

    const swappedBannerHtml = slot.isSwapped && slot.originalEx ? `
        <div class="ex-swapped-banner">
            <div class="ex-swapped-info">
                <span class="ex-swapped-tag">🔄 Séance uniquement</span>
                <span class="ex-swapped-orig">Remplace : <b>${escapeHTML(slot.originalEx.name)}</b></span>
            </div>
            <div class="ex-swapped-actions">
                <button type="button" class="btn-restore-ex" onclick="restoreSwappedExercise(${slotIdx})">Rétablir</button>
                <button type="button" class="btn-perm-ex" onclick="makeSwapPermanent(${slotIdx})">Rendre définitif</button>
            </div>
        </div>
    ` : '';

    const subLabelHtml = subLabel ? `<span class="ss-sub-badge">${escapeHTML(subLabel)}</span>` : '';
    const addSetBtnHtml = inSuperset
        ? ''
        : `<button class="btn-add-set" onclick="addSet('${safeExId}')">+ Ajouter une série</button>`;

    card.innerHTML = `
        <div class="exercise-header">
            <div class="exercise-header-top">
                <div class="exercise-title-wrap">
                    ${subLabelHtml}
                    <h3>${escapeHTML(slot.name)}</h3>
                </div>
                <div class="exercise-header-actions">
                    <span id="ex-done-badge-${escapeHTML(slot.id)}" class="ex-done-badge hidden">✓ Terminé</span>
                    ${best.maxKg > 0 ? `<span class="ex-best-badge" title="Meilleur 1RM estimé : ${best.max1RM} kg">🏆 Max: ${best.maxKg}kg</span>` : ''}
                    <button type="button" class="btn-swap-ex" onclick="openSwapExerciseModal(${slotIdx})" title="Remplacer ou gérer le superset">${swapSvg}</button>
                </div>
            </div>
            ${swappedBannerHtml}
            <input type="text" class="ex-note-input" placeholder="Ajouter une note (réglage banc, ressenti...)" value="${escapeHTML(noteVal)}" oninput="saveExerciseNote('${safeExId}', this.value)">
        </div>
        <div class="sets-container" id="sets-${escapeHTML(slot.id)}"></div>
        ${addSetBtnHtml}
    `;

    return card;
}

/**
 * Rend ou re-rend l'ensemble des cartes d'exercices et blocs superset de la séance en cours.
 * @param {boolean} [animate=false] - Jouer l'animation d'apparition en cascade
 */
function renderWorkoutExerciseList(animate = false) {
    const listContainer = document.getElementById('workout-exercises-list');
    if (!listContainer) return;
    listContainer.innerHTML = '';

    const blocks = groupExercisesForRender(activeSessionExercises);
    blocks.forEach((block, bIdx) => {
        if (block.type === 'superset') {
            const groupCard = document.createElement('div');
            groupCard.id = `superset-group-${block.groupId}`;
            groupCard.dataset.groupId = block.groupId;
            groupCard.className = `superset-group-card${animate ? ' stagger-item' : ''}`;
            if (animate) groupCard.style.animationDelay = `${bIdx * 50}ms`;

            const safeGid = escapeJSAttr(block.groupId);
            const ssTitle = block.items.length >= 3 ? `TRISET ${block.label}` : `SUPERSET ${block.label}`;
            const header = document.createElement('div');
            header.className = 'superset-group-header';
            header.innerHTML = `
                <div class="superset-header-left">
                    <span class="superset-badge">⚡ ${escapeHTML(ssTitle)}</span>
                    <span class="superset-rest-pill">Repos tour : ${block.groupRest}s</span>
                </div>
                <div class="superset-header-right">
                    <span id="ss-done-badge-${escapeHTML(block.groupId)}" class="ex-done-badge hidden">✓ Terminé</span>
                    <button type="button" class="btn-unlink-ss" onclick="unlinkWorkoutSuperset('${safeGid}', 'session')" title="Délier ce superset pour cette séance">Délier</button>
                </div>
            `;
            groupCard.appendChild(header);

            const body = document.createElement('div');
            body.className = 'superset-group-body';
            block.items.forEach((item, idxInGroup) => {
                const memberCard = createOrUpdateExerciseCard(item.slotIdx, {
                    animate: false,
                    inSuperset: true,
                    subLabel: item.subLabel
                });
                if (memberCard) body.appendChild(memberCard);
                if (idxInGroup < block.items.length - 1) {
                    const divider = document.createElement('div');
                    divider.className = 'superset-chain-divider';
                    divider.innerHTML = '<span>⚡ Enchaîner sans repos</span>';
                    body.appendChild(divider);
                }
            });
            groupCard.appendChild(body);

            const addRoundBtn = document.createElement('button');
            addRoundBtn.type = 'button';
            addRoundBtn.className = 'btn-add-set btn-add-round';
            addRoundBtn.textContent = `+ Ajouter un tour (${block.items.map(i => i.subLabel).join(' + ')})`;
            addRoundBtn.onclick = () => addSupersetRound(block.groupId);
            groupCard.appendChild(addRoundBtn);

            listContainer.appendChild(groupCard);
        } else {
            const card = createOrUpdateExerciseCard(block.slotIdx, {
                animate,
                inSuperset: false,
                subLabel: null
            });
            if (card) listContainer.appendChild(card);
        }
    });

    activeSessionExercises.forEach(slot => renderSets(slot.id));
    blocks.forEach(block => {
        if (block.type === 'superset') updateSupersetGroupStatus(block.groupId);
    });
}

/**
 * Ajoute un tour complet (1 série synchronisée) à tous les exercices d'un superset.
 * @param {string} groupId - L'identifiant du groupe de superset
 */
window.addSupersetRound = function(groupId) {
    const members = activeSessionExercises.filter(s => s.supersetGroup === groupId);
    if (members.length === 0) return;

    members.forEach(slot => {
        const sets = currentWorkoutData[slot.id] || [];
        const last = sets[sets.length - 1];
        sets.push({ kg: last?.kg || '', reps: last?.reps || '', checked: false });
        currentWorkoutData[slot.id] = sets;
        renderSets(slot.id);
    });
    updateSupersetGroupStatus(groupId);
    updateWorkoutProgress();
    saveDraft();
    showToast('Tour ajouté au superset');
};

/**
 * Lie un exercice à l'exercice suivant en superset pendant la séance (et optionnellement dans le programme).
 * @param {number} slotIdx - Index du premier exercice
 * @param {'session'|'permanent'} [mode='session'] - Portée de la liaison
 */
window.linkWorkoutSuperset = function(slotIdx, mode = 'session') {
    if (slotIdx < 0 || slotIdx >= activeSessionExercises.length - 1) return;
    const a = activeSessionExercises[slotIdx];
    const b = activeSessionExercises[slotIdx + 1];

    if (a.supersetGroup && b.supersetGroup) {
        const targetGid = a.supersetGroup;
        const mergeGid = b.supersetGroup;
        for (let k = slotIdx + 1; k < activeSessionExercises.length && activeSessionExercises[k].supersetGroup === mergeGid; k++) {
            activeSessionExercises[k].supersetGroup = targetGid;
        }
    } else if (a.supersetGroup) {
        b.supersetGroup = a.supersetGroup;
    } else if (b.supersetGroup) {
        a.supersetGroup = b.supersetGroup;
    } else {
        const gid = 'ss_' + Date.now();
        a.supersetGroup = gid;
        b.supersetGroup = gid;
    }
    normalizeSupersetGroups(activeSessionExercises);

    if (mode === 'permanent' && activeWorkoutDay) {
        saveSupersetGroupsToActiveProgram(activeWorkoutDay.id, activeSessionExercises);
        showToast('⚡ Superset lié définitivement');
    } else {
        showToast('⚡ Superset lié pour cette séance');
    }

    renderWorkoutExerciseList(false);
    updateWorkoutProgress();
    saveDraft();
};

/**
 * Délie un groupe de superset pendant la séance (et optionnellement dans le programme).
 * @param {string} groupId - Identifiant du groupe de superset
 * @param {'session'|'permanent'} [mode='session'] - Portée de la suppression du lien
 */
window.unlinkWorkoutSuperset = function(groupId, mode = 'session') {
    let changed = false;
    activeSessionExercises.forEach(slot => {
        if (slot.supersetGroup === groupId) {
            delete slot.supersetGroup;
            changed = true;
        }
    });
    if (!changed) return;
    normalizeSupersetGroups(activeSessionExercises);

    if (mode === 'permanent' && activeWorkoutDay) {
        saveSupersetGroupsToActiveProgram(activeWorkoutDay.id, activeSessionExercises);
        showToast('Superset délié définitivement');
    } else {
        showToast('Superset délié pour cette séance');
    }

    renderWorkoutExerciseList(false);
    updateWorkoutProgress();
    saveDraft();
};

/**
 * Ouvre le calculateur de disques pré-rempli avec la charge actuelle d'une série.
 * @param {string} exId - L'ID de l'exercice
 * @param {number} setIndex - L'index de la série
 */
window.openSetPlateCalculator = function(exId, setIndex) {
    const kg = currentWorkoutData[exId]?.[setIndex]?.kg;
    openPlateCalculator(kg || 60);
};

/**
 * Démarre une nouvelle séance complète pour la journée sélectionnée.
 * Prépare les données (via historique/brouillons/références et remplacements temporaires) pour pré-remplir l'UI.
 * @param {string} dayId - L'ID de la journée (ex: "lundi")
 */
window.startWorkout = function(dayId) {
    const targetDay = getProgDays().find(d => d.id === dayId);
    if (!targetDay) {
        switchView('home');
        return;
    }

    resetSessionTimer();
    setWakeLock(true);
    activeWorkoutDay = targetDay;
    currentWorkoutData = {};
    lastSessionRefData = {};

    const drafts = safeJSONParse(localStorage.getItem(getKey('my_workout_drafts')), {});
    const draftSwaps = safeJSONParse(localStorage.getItem(getKey('my_workout_draft_swaps')), {});
    const draftSupersets = safeJSONParse(localStorage.getItem(getKey('my_workout_draft_supersets')), {});
    const dayDraft = drafts[dayId] || {};
    const dayDraftSwaps = draftSwaps[dayId] || {};
    const dayDraftSS = draftSupersets[dayId] || null;

    const progExos = getProgExo(dayId) || [];
    activeSessionExercises = progExos.map((origEx, idx) => {
        const swapped = dayDraftSwaps[origEx.id];
        const ssGroup = (dayDraftSS && Object.prototype.hasOwnProperty.call(dayDraftSS, idx))
            ? dayDraftSS[idx]
            : (origEx.supersetGroup || null);
        const base = (swapped && swapped.id && swapped.name)
            ? {
                id: swapped.id,
                name: swapped.name,
                sets: swapped.sets ?? origEx.sets ?? 3,
                rest: swapped.rest ?? origEx.rest ?? 90,
                originalEx: { ...origEx },
                isSwapped: true
            }
            : {
                id: origEx.id,
                name: origEx.name,
                sets: origEx.sets ?? 3,
                rest: origEx.rest ?? 90,
                originalEx: null,
                isSwapped: false
            };
        if (ssGroup) base.supersetGroup = ssGroup;
        return base;
    });
    normalizeSupersetGroups(activeSessionExercises);

    switchView('workout');
    headerSubtitle.textContent = activeWorkoutDay.focus
        ? `${activeWorkoutDay.name} - ${activeWorkoutDay.focus}`
        : activeWorkoutDay.name;

    const container = document.createElement('div');
    container.className = 'workout-container';

    const timerBanner = document.createElement('div');
    timerBanner.className = 'session-timer-banner';
    const calcSvg = '<svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="2" width="16" height="20" rx="2"></rect><line x1="8" y1="6" x2="16" y2="6"></line><line x1="8" y1="10" x2="8" y2="10"></line><line x1="12" y1="10" x2="12" y2="10"></line><line x1="16" y1="10" x2="16" y2="10"></line><line x1="8" y1="14" x2="8" y2="14"></line><line x1="12" y1="14" x2="12" y2="14"></line><line x1="16" y1="14" x2="16" y2="14"></line><line x1="8" y1="18" x2="8" y2="18"></line><line x1="12" y1="18" x2="16" y2="18"></line></svg>';

    timerBanner.innerHTML = `
        <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"></circle>
            <polyline points="12 6 12 12 16 14"></polyline>
        </svg>
        <span>Durée séance</span>
        <span id="session-timer-display" class="session-timer-value">--:--</span>
        <button class="plate-calc-trigger" onclick="openPlateCalculator(60)" title="Calculateur de disques">${calcSvg}</button>
        <button id="session-start-btn" class="session-start-btn" onclick="toggleSessionTimer()">▶</button>
    `;
    container.appendChild(timerBanner);

    const progressBanner = document.createElement('div');
    progressBanner.className = 'workout-progress-container';
    progressBanner.innerHTML = `
        <div class="workout-progress-header">
            <span>Progression séance</span>
            <span id="workout-progress-text">0 / 0 séries (0%)</span>
        </div>
        <div class="workout-progress-bar">
            <div id="workout-progress-fill" class="workout-progress-fill" style="width: 0%;"></div>
        </div>
    `;
    container.appendChild(progressBanner);

    activeSessionExercises.forEach(slot => {
        currentWorkoutData[slot.id] = initSetsForExercise(slot, dayId, dayDraft);
    });

    const exercisesListEl = document.createElement('div');
    exercisesListEl.id = 'workout-exercises-list';
    container.appendChild(exercisesListEl);

    const saveBtn = document.createElement('button');
    saveBtn.className = 'btn-save-workout';
    saveBtn.textContent = 'Terminer & Sauvegarder';
    saveBtn.onclick = saveWorkout;
    container.appendChild(saveBtn);

    mainContent.appendChild(container);
    renderWorkoutExerciseList(true);
    updateWorkoutProgress();
};

/**
 * Ouvre la modale de remplacement d'exercice à la volée (pour la séance ou définitivement).
 * @param {number} slotIdx - L'index du créneau dans activeSessionExercises
 */
window.openSwapExerciseModal = function(slotIdx) {
    const slot = activeSessionExercises[slotIdx];
    if (!slot || !activeWorkoutDay) return;

    const existing = document.getElementById('swap-modal');
    if (existing) existing.remove();

    const activeProg = getActiveProgram();
    let selectedScope = 'session';
    const otherIds = new Set(
        activeSessionExercises
            .filter((_, i) => i !== slotIdx)
            .map(e => e.id)
    );

    const suggestedCat = typeof findCatalogCategory === 'function'
        ? findCatalogCategory(slot.id, slot.name)
        : null;
    const suggestedIds = new Set();

    const buildItemBtn = (item, catLabel = '') => {
        const isCurrent = item.id === slot.id;
        const isUsedElsewhere = otherIds.has(item.id);
        const disabled = isCurrent || isUsedElsewhere;
        const safeId = escapeJSAttr(item.id);
        const safeName = escapeJSAttr(item.name);
        const searchStr = escapeHTML(`${item.name} ${catLabel}`.toLowerCase());
        const metaText = isCurrent
            ? 'Actuel'
            : (isUsedElsewhere ? 'Déjà dans la séance' : `${item.sets ?? 3}× • ${item.rest ?? 90}s`);
        return `
            <button type="button" class="picker-item-btn" data-search="${searchStr}" ${disabled ? 'disabled' : ''}
                    onclick="pickSwapExercise(${slotIdx}, '${safeId}', '${safeName}', ${item.sets ?? 3}, ${item.rest ?? 90})">
                <span class="picker-item-name">${escapeHTML(item.name)}</span>
                <span class="picker-item-meta">${escapeHTML(metaText)}</span>
            </button>
        `;
    };

    let categoriesHtml = '';

    // 1. Alternatives suggérées du même groupe musculaire
    if (suggestedCat && typeof EXERCISE_CATALOG === 'object' && EXERCISE_CATALOG[suggestedCat]) {
        const suggestions = EXERCISE_CATALOG[suggestedCat].filter(item => item.id !== slot.id);
        if (suggestions.length > 0) {
            suggestions.forEach(item => suggestedIds.add(item.id));
            categoriesHtml += `
                <div class="picker-category">
                    <div class="picker-cat-title">💡 Alternatives suggérées (${escapeHTML(suggestedCat)})</div>
                    <div class="picker-cat-items">${suggestions.map(item => buildItemBtn(item, suggestedCat)).join('')}</div>
                </div>
            `;
        }
    }

    // 2. Exercices personnalisés de l'utilisateur
    const customExos = typeof getUserCustomExercises === 'function' ? getUserCustomExercises() : [];
    if (customExos.length > 0) {
        categoriesHtml += `
            <div class="picker-category">
                <div class="picker-cat-title">⭐ Mes exercices personnalisés</div>
                <div class="picker-cat-items">${customExos.map(item => buildItemBtn(item, 'personnalisé custom')).join('')}</div>
            </div>
        `;
    }

    // 3. Reste du catalogue
    if (typeof EXERCISE_CATALOG === 'object' && EXERCISE_CATALOG) {
        Object.entries(EXERCISE_CATALOG).forEach(([catName, exList]) => {
            const filtered = exList.filter(item => !suggestedIds.has(item.id));
            if (filtered.length === 0) return;
            categoriesHtml += `
                <div class="picker-category">
                    <div class="picker-cat-title">${escapeHTML(catName)}</div>
                    <div class="picker-cat-items">${filtered.map(item => buildItemBtn(item, catName)).join('')}</div>
                </div>
            `;
        });
    }

    let supersetActionHtml = '';
    const nextSlot = slotIdx < activeSessionExercises.length - 1 ? activeSessionExercises[slotIdx + 1] : null;
    if (slot.supersetGroup) {
        const safeGid = escapeJSAttr(slot.supersetGroup);
        supersetActionHtml += `
            <button type="button" class="swap-superset-btn unlink" id="swap-ss-unlink-btn" onclick="const m=document.getElementById('swap-modal'); const sc=m?.dataset?.scope==='permanent'?'permanent':'session'; m?.remove(); unlinkWorkoutSuperset('${safeGid}', sc);">
                🔓 Délier du superset
            </button>
        `;
    }
    if (nextSlot && !(slot.supersetGroup && slot.supersetGroup === nextSlot.supersetGroup)) {
        supersetActionHtml += `
            <button type="button" class="swap-superset-btn" id="swap-ss-link-btn" onclick="const m=document.getElementById('swap-modal'); const sc=m?.dataset?.scope==='permanent'?'permanent':'session'; m?.remove(); linkWorkoutSuperset(${slotIdx}, sc);">
                ⚡ Lier en superset avec « ${escapeHTML(nextSlot.name)} »
            </button>
        `;
    }

    const quickActionsHtml = (slot.isSwapped && slot.originalEx) || supersetActionHtml ? `
        <div class="swap-quick-actions">
            ${slot.isSwapped && slot.originalEx ? `
            <button type="button" class="btn-restore-ex" onclick="document.getElementById('swap-modal')?.remove(); restoreSwappedExercise(${slotIdx});">
                ↩ Rétablir : ${escapeHTML(slot.originalEx.name)}
            </button>
            <button type="button" class="btn-perm-ex" onclick="document.getElementById('swap-modal')?.remove(); makeSwapPermanent(${slotIdx});">
                💾 Rendre définitif dans le programme
            </button>
            ` : ''}
            ${supersetActionHtml}
        </div>
    ` : '';

    const modal = document.createElement('div');
    modal.id = 'swap-modal';
    modal.innerHTML = `
        <div class="confirm-backdrop"></div>
        <div class="picker-box swap-box">
            <div class="picker-header">
                <div style="min-width: 0;">
                    <h3>🔄 Remplacer l'exercice</h3>
                    <div class="swap-subtitle">Actuel : <b>${escapeHTML(slot.name)}</b></div>
                </div>
                <button type="button" class="picker-close-btn" id="swap-close-btn">✕</button>
            </div>
            ${quickActionsHtml}
            <div class="swap-scope-toggle" role="radiogroup" aria-label="Portée du remplacement">
                <button type="button" class="swap-scope-btn active" data-scope="session">
                    <span class="swap-scope-title">Cette séance uniquement</span>
                    <span class="swap-scope-sub">Revient à la normale ensuite</span>
                </button>
                <button type="button" class="swap-scope-btn permanent" data-scope="permanent">
                    <span class="swap-scope-title">Définitivement</span>
                    <span class="swap-scope-sub">Modifie le programme</span>
                </button>
            </div>
            <div id="swap-permanent-hint" class="swap-permanent-hint hidden">
                ⚠️ Cet exercice sera remplacé dans le programme « <b>${escapeHTML(activeProg.name)}</b> ».
            </div>
            <input type="text" id="swap-search-input" class="picker-search" placeholder="🔍 Rechercher ou saisir un exercice..." autocomplete="off">
            <button type="button" class="btn-custom-ex" id="swap-custom-btn">+ Créer un exercice personnalisé</button>
            <div class="picker-list" id="swap-picker-list">
                ${categoriesHtml}
            </div>
        </div>
    `;
    document.body.appendChild(modal);

    const getScope = () => selectedScope;
    modal.dataset.scope = selectedScope;

    const hintEl = document.getElementById('swap-permanent-hint');
    modal.querySelectorAll('.swap-scope-btn').forEach(btn => {
        btn.onclick = () => {
            selectedScope = btn.dataset.scope;
            modal.dataset.scope = selectedScope;
            modal.querySelectorAll('.swap-scope-btn').forEach(b => b.classList.toggle('active', b === btn));
            if (hintEl) hintEl.classList.toggle('hidden', selectedScope !== 'permanent');
        };
    });

    const searchInput = document.getElementById('swap-search-input');
    const customBtn = document.getElementById('swap-custom-btn');

    searchInput.oninput = () => {
        const raw = searchInput.value.trim();
        const q = raw.toLowerCase();
        if (customBtn) {
            customBtn.textContent = raw
                ? `+ Remplacer par « ${raw} »`
                : '+ Créer un exercice personnalisé';
        }
        modal.querySelectorAll('.picker-category').forEach(catEl => {
            let visibleCount = 0;
            catEl.querySelectorAll('.picker-item-btn').forEach(btn => {
                const match = !q || btn.dataset.search.includes(q);
                btn.style.display = match ? 'flex' : 'none';
                if (match) visibleCount++;
            });
            catEl.style.display = visibleCount > 0 ? 'block' : 'none';
        });
    };

    if (customBtn) {
        customBtn.onclick = () => {
            const name = searchInput.value.trim();
            if (!name) {
                searchInput.placeholder = 'Saisissez le nom de l\'exercice ici...';
                searchInput.classList.add('shake');
                setTimeout(() => searchInput.classList.remove('shake'), 400);
                searchInput.focus();
                return;
            }
            const customId = 'ex_' + Date.now();
            modal.remove();
            executeExerciseSwap(slotIdx, { id: customId, name, sets: slot.sets ?? 3, rest: slot.rest ?? 90 }, getScope());
        };
    }

    document.getElementById('swap-close-btn').onclick = () => modal.remove();
    modal.querySelector('.confirm-backdrop').onclick = () => modal.remove();
};

window.pickSwapExercise = function(slotIdx, exId, name, sets, rest) {
    const modal = document.getElementById('swap-modal');
    const mode = modal?.dataset?.scope === 'permanent' ? 'permanent' : 'session';
    if (modal) modal.remove();
    executeExerciseSwap(slotIdx, { id: exId, name, sets, rest }, mode);
};

/**
 * Exécute le remplacement d'un exercice pendant la séance (temporaire ou permanent).
 * @param {number} slotIdx - Index du créneau dans activeSessionExercises
 * @param {Object} newEx - Nouvel exercice ({ id, name, sets, rest })
 * @param {'session'|'permanent'} mode - Portée du remplacement
 */
window.executeExerciseSwap = function(slotIdx, newEx, mode = 'session') {
    const slot = activeSessionExercises[slotIdx];
    if (!slot || !activeWorkoutDay || !newEx || !newEx.id || !newEx.name) return;

    const performSwap = () => {
        const oldId = slot.id;
        const prevSS = slot.supersetGroup;
        const setsCount = slot.sets ?? newEx.sets ?? 3;
        const restTime = newEx.rest ?? slot.rest ?? 90;
        const origEx = slot.originalEx || {
            id: slot.id,
            name: slot.name,
            sets: slot.sets ?? 3,
            rest: slot.rest ?? 90
        };

        if (mode === 'permanent') {
            const ok = replaceExerciseInActiveProgram(activeWorkoutDay.id, origEx.id, slotIdx, {
                id: newEx.id,
                name: newEx.name,
                sets: setsCount,
                rest: restTime
            });
            activeSessionExercises[slotIdx] = {
                id: newEx.id,
                name: newEx.name,
                sets: setsCount,
                rest: restTime,
                originalEx: null,
                isSwapped: false
            };
            showToast(ok ? '✓ Remplacé définitivement dans le programme' : 'Remplacé pour cette séance');
        } else {
            if (newEx.id === origEx.id) {
                activeSessionExercises[slotIdx] = {
                    id: origEx.id,
                    name: origEx.name,
                    sets: origEx.sets ?? 3,
                    rest: origEx.rest ?? 90,
                    originalEx: null,
                    isSwapped: false
                };
                showToast('↩ Exercice du programme rétabli');
            } else {
                activeSessionExercises[slotIdx] = {
                    id: newEx.id,
                    name: newEx.name,
                    sets: setsCount,
                    rest: restTime,
                    originalEx: origEx,
                    isSwapped: true
                };
                showToast('🔄 Remplacé pour cette séance uniquement');
            }
        }
        if (prevSS) activeSessionExercises[slotIdx].supersetGroup = prevSS;

        if (oldId !== activeSessionExercises[slotIdx].id) {
            delete currentWorkoutData[oldId];
        }
        currentWorkoutData[activeSessionExercises[slotIdx].id] = initSetsForExercise(
            activeSessionExercises[slotIdx],
            activeWorkoutDay.id,
            {}
        );

        const renderInfo = getSlotRenderInfo(slotIdx);
        createOrUpdateExerciseCard(slotIdx, {
            animate: false,
            inSuperset: renderInfo.inSuperset,
            subLabel: renderInfo.subLabel
        });
        renderSets(activeSessionExercises[slotIdx].id);
        if (renderInfo.inSuperset && renderInfo.groupId) {
            const restPill = document.querySelector(`#superset-group-${renderInfo.groupId} .superset-rest-pill`);
            if (restPill) restPill.textContent = `Repos tour : ${renderInfo.groupRest}s`;
            updateSupersetGroupStatus(renderInfo.groupId);
        }
        updateWorkoutProgress();
        saveDraft();
    };

    const hasChecked = Array.isArray(currentWorkoutData[slot.id]) && currentWorkoutData[slot.id].some(s => s.checked);
    if (hasChecked) {
        showConfirm('Des séries sont déjà validées sur cet exercice. Le remplacer quand même ?', performSwap);
    } else {
        performSwap();
    }
};

/**
 * Rétablit l'exercice original du programme sur un créneau temporairement remplacé.
 * @param {number} slotIdx - Index du créneau
 */
window.restoreSwappedExercise = function(slotIdx) {
    const slot = activeSessionExercises[slotIdx];
    if (!slot || !slot.isSwapped || !slot.originalEx || !activeWorkoutDay) return;

    const doRestore = () => {
        const oldId = slot.id;
        const prevSS = slot.supersetGroup;
        const origEx = slot.originalEx;
        activeSessionExercises[slotIdx] = {
            id: origEx.id,
            name: origEx.name,
            sets: origEx.sets ?? 3,
            rest: origEx.rest ?? 90,
            originalEx: null,
            isSwapped: false
        };
        if (prevSS) activeSessionExercises[slotIdx].supersetGroup = prevSS;
        if (oldId !== origEx.id) {
            delete currentWorkoutData[oldId];
        }
        currentWorkoutData[origEx.id] = initSetsForExercise(
            activeSessionExercises[slotIdx],
            activeWorkoutDay.id,
            {}
        );
        const renderInfo = getSlotRenderInfo(slotIdx);
        createOrUpdateExerciseCard(slotIdx, {
            animate: false,
            inSuperset: renderInfo.inSuperset,
            subLabel: renderInfo.subLabel
        });
        renderSets(origEx.id);
        if (renderInfo.inSuperset && renderInfo.groupId) {
            const restPill = document.querySelector(`#superset-group-${renderInfo.groupId} .superset-rest-pill`);
            if (restPill) restPill.textContent = `Repos tour : ${renderInfo.groupRest}s`;
            updateSupersetGroupStatus(renderInfo.groupId);
        }
        updateWorkoutProgress();
        saveDraft();
        showToast('↩ Exercice du programme rétabli');
    };

    const hasChecked = Array.isArray(currentWorkoutData[slot.id]) && currentWorkoutData[slot.id].some(s => s.checked);
    if (hasChecked) {
        showConfirm('Des séries sont déjà validées sur cet exercice. Rétablir l\'exercice du programme ?', doRestore);
    } else {
        doRestore();
    }
};

/**
 * Enregistre définitivement dans le programme actif un remplacement qui était temporaire.
 * @param {number} slotIdx - Index du créneau
 */
window.makeSwapPermanent = function(slotIdx) {
    const slot = activeSessionExercises[slotIdx];
    if (!slot || !slot.isSwapped || !slot.originalEx || !activeWorkoutDay) return;

    const activeProg = getActiveProgram();
    showConfirm(
        `Remplacer définitivement « ${slot.originalEx.name} » par « ${slot.name} » dans le programme « ${activeProg.name} » ?`,
        () => {
            const ok = replaceExerciseInActiveProgram(activeWorkoutDay.id, slot.originalEx.id, slotIdx, {
                id: slot.id,
                name: slot.name,
                sets: slot.sets ?? 3,
                rest: slot.rest ?? 90
            });
            if (!ok) {
                showToast('Impossible de mettre à jour le programme');
                return;
            }
            slot.isSwapped = false;
            slot.originalEx = null;
            const renderInfo = getSlotRenderInfo(slotIdx);
            createOrUpdateExerciseCard(slotIdx, {
                animate: false,
                inSuperset: renderInfo.inSuperset,
                subLabel: renderInfo.subLabel
            });
            renderSets(slot.id);
            if (renderInfo.inSuperset && renderInfo.groupId) {
                updateSupersetGroupStatus(renderInfo.groupId);
            }
            saveDraft();
            showToast('✓ Enregistré définitivement dans le programme');
        }
    );
};

/**
 * Sauvegarde silencieusement l'état en cours d'une séance (brouillon + remplacements temporaires)
 * pour prévenir les pertes de données en cas de fermeture/crash.
 */
function saveDraft() {
    if (!activeWorkoutDay) return;
    const drafts = safeJSONParse(localStorage.getItem(getKey('my_workout_drafts')), {});
    drafts[activeWorkoutDay.id] = currentWorkoutData;
    localStorage.setItem(getKey('my_workout_drafts'), JSON.stringify(drafts));

    const draftSwaps = safeJSONParse(localStorage.getItem(getKey('my_workout_draft_swaps')), {});
    const daySwaps = {};
    activeSessionExercises.forEach(slot => {
        if (slot.isSwapped && slot.originalEx) {
            daySwaps[slot.originalEx.id] = {
                id: slot.id,
                name: slot.name,
                sets: slot.sets ?? 3,
                rest: slot.rest ?? 90
            };
        }
    });
    if (Object.keys(daySwaps).length > 0) {
        draftSwaps[activeWorkoutDay.id] = daySwaps;
    } else {
        delete draftSwaps[activeWorkoutDay.id];
    }
    localStorage.setItem(getKey('my_workout_draft_swaps'), JSON.stringify(draftSwaps));

    const draftSupersets = safeJSONParse(localStorage.getItem(getKey('my_workout_draft_supersets')), {});
    const progExos = getProgExo(activeWorkoutDay.id) || [];
    let ssDiffers = false;
    const ssSnapshot = {};
    activeSessionExercises.forEach((slot, idx) => {
        const curGid = slot.supersetGroup || null;
        const origGid = progExos[idx]?.supersetGroup || null;
        if (curGid !== origGid) ssDiffers = true;
        ssSnapshot[idx] = curGid;
    });
    if (ssDiffers) {
        draftSupersets[activeWorkoutDay.id] = ssSnapshot;
    } else {
        delete draftSupersets[activeWorkoutDay.id];
    }
    localStorage.setItem(getKey('my_workout_draft_supersets'), JSON.stringify(draftSupersets));
}

/**
 * Efface le brouillon, les remplacements et les modifications de superset temporaires de la séance en cours.
 */
function clearDraft() {
    if (!activeWorkoutDay) return;
    const drafts = safeJSONParse(localStorage.getItem(getKey('my_workout_drafts')), {});
    delete drafts[activeWorkoutDay.id];
    localStorage.setItem(getKey('my_workout_drafts'), JSON.stringify(drafts));

    const draftSwaps = safeJSONParse(localStorage.getItem(getKey('my_workout_draft_swaps')), {});
    delete draftSwaps[activeWorkoutDay.id];
    localStorage.setItem(getKey('my_workout_draft_swaps'), JSON.stringify(draftSwaps));

    const draftSupersets = safeJSONParse(localStorage.getItem(getKey('my_workout_draft_supersets')), {});
    delete draftSupersets[activeWorkoutDay.id];
    localStorage.setItem(getKey('my_workout_draft_supersets'), JSON.stringify(draftSupersets));
}

/**
 * Ajoute une série supplémentaires à un exercice pendant une séance (pré-remplie avec la série précédente).
 * @param {string} exId - L'identifiant de l'exercice
 */
window.addSet = function (exId) {
    const sets = currentWorkoutData[exId];
    const last = sets[sets.length - 1];
    currentWorkoutData[exId].push({ kg: last?.kg || '', reps: last?.reps || '', checked: false });
    renderSets(exId);
    updateWorkoutProgress();
    saveDraft();
};

/**
 * Vérifie si une série constitue un nouveau Record Personnel (PR) par rapport à l'historique.
 * @param {string} exId - L'ID de l'exercice
 * @param {Object} set - La série { kg, reps, checked }
 * @returns {boolean} true si c'est un PR validé
 */
function isSetPR(exId, set) {
    if (!set.checked || !set.kg || !set.reps) return false;
    const best = getHistoricalBest(exId);
    if (best.max1RM === 0) return false; // Pas d'historique antérieur = 1ère séance
    const current1RM = calcOneRM(set.kg, set.reps);
    const currentKg = parseFloat(set.kg) || 0;
    return current1RM > best.max1RM || currentKg > best.maxKg;
}

/**
 * Valide ou invalide une série spécifique.
 * Met à jour l'UI, détecte les PR, déclenche le chronomètre de séance si non lancé, et lance le Timer de Repos.
 * @param {string} exId - L'ID de l'exercice
 * @param {number} setIndex - L'index de la série dans le tableau
 */
window.toggleCheck = function (exId, setIndex) {
    const isChecked = currentWorkoutData[exId][setIndex].checked;
    currentWorkoutData[exId][setIndex].checked = !isChecked;

    const exoDef = activeSessionExercises.find(e => e.id === exId)
        || getProgExo(activeWorkoutDay.id).find(e => e.id === exId);
    let nextTargetInfo = null;

    if (!isChecked) {
        // Démarrage auto du chrono de séance à la 1ère série cochée si jamais lancé
        if (!sessionTimerInterval && sessionAccumulatedMs === 0) {
            startSessionTimer();
        }
        const set = currentWorkoutData[exId][setIndex];
        const isPR = isSetPR(exId, set);

        if (exoDef && exoDef.supersetGroup) {
            const members = activeSessionExercises.filter(s => s.supersetGroup === exoDef.supersetGroup);
            const curIdx = members.findIndex(m => m.id === exId);
            let nextMember = null;
            for (let offset = 1; offset < members.length; offset++) {
                const cand = members[(curIdx + offset) % members.length];
                const candSet = currentWorkoutData[cand.id]?.[setIndex];
                if (candSet && !candSet.checked) {
                    nextMember = cand;
                    break;
                }
            }
            if (nextMember) {
                nextTargetInfo = { groupId: exoDef.supersetGroup, exId: nextMember.id, setIndex };
                showToast(isPR
                    ? `🏆 PR ! Enchaîne sur ${nextMember.name} (Série ${setIndex + 1})`
                    : `⚡ Enchaîne sur ${nextMember.name} (Série ${setIndex + 1})`);
            } else {
                if (isPR) showToast('🏆 Nouveau Record Personnel (PR) !');
                const groupRest = members[members.length - 1]?.rest ?? 60;
                if (groupRest > 0) startTimer(groupRest);
            }
        } else {
            if (isPR) showToast('🏆 Nouveau Record Personnel (PR) !');
            const rest = exoDef?.rest ?? 90;
            if (rest > 0) startTimer(rest);
        }
    }

    renderSets(exId);
    if (exoDef && exoDef.supersetGroup) {
        const groupEl = document.getElementById(`superset-group-${exoDef.supersetGroup}`);
        if (groupEl) {
            groupEl.querySelectorAll('.set-block.superset-next-target').forEach(el => el.classList.remove('superset-next-target'));
        }
        if (nextTargetInfo) {
            const nextRow = document.getElementById(`set-row-${nextTargetInfo.exId}-${nextTargetInfo.setIndex}`);
            const nextBlock = nextRow?.closest('.set-block');
            if (nextBlock) {
                nextBlock.classList.add('superset-next-target');
            }
        }
        updateSupersetGroupStatus(exoDef.supersetGroup);
    }
    updateWorkoutProgress();
    saveDraft();
};

window.deleteSet = function (exId, setIndex) {
    if (currentWorkoutData[exId].length > 1) {
        currentWorkoutData[exId].splice(setIndex, 1);
        renderSets(exId);
        updateWorkoutProgress();
        saveDraft();
    } else {
        showToast("Impossible de supprimer la dernière série");
    }
};

window.updateInput = function (exId, setIndex, field, value) {
    currentWorkoutData[exId][setIndex][field] = value;
    saveDraft();
};

window.stepInput = function (exId, setIndex, field, delta) {
    const current = parseFloat(currentWorkoutData[exId][setIndex][field]) || 0;
    const next = Math.max(0, Math.round((current + delta) * 10) / 10);
    currentWorkoutData[exId][setIndex][field] = String(next);
    renderSets(exId);
    saveDraft();
};

window.renderSets = function (exId) {
    const container = document.getElementById(`sets-${exId}`);
    if (!container) return;

    const sets = currentWorkoutData[exId];
    const prevSets = lastSessionRefData[exId] || [];
    const allChecked = sets.length > 0 && sets.every(s => s.checked);
    const card = container.closest('.exercise-card');
    const doneBadge = document.getElementById(`ex-done-badge-${exId}`);
    if (card) card.classList.toggle('exercise-completed', allChecked);
    if (doneBadge) doneBadge.classList.toggle('hidden', !allChecked);
    const exObj = activeSessionExercises.find(s => s.id === exId);
    if (exObj && exObj.supersetGroup) {
        updateSupersetGroupStatus(exObj.supersetGroup);
    }

    let html = '';

    sets.forEach((set, i) => {
        const checkedClass = set.checked ? 'completed' : '';
        const prBadge = isSetPR(exId, set) ? '<span class="pr-badge" title="Record Personnel !">🏆 PR</span>' : '';
        const prev = prevSets[i];
        const prevText = (prev && (prev.kg || prev.reps))
            ? `<span>Précédent :<br><b style="color: var(--text);">${escapeHTML(prev.kg || 0)}kg × ${escapeHTML(prev.reps || 0)}</b></span>`
            : '';

        const checkIcon = set.checked ?
            '<svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>' :
            '<svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle></svg>';

        const safeExId = escapeJSAttr(exId);
        html += `
            <div class="set-block ${checkedClass}">
                <div class="set-row" id="set-row-${escapeHTML(exId)}-${i}">
                    <div class="set-number" onclick="openSetPlateCalculator('${safeExId}', ${i})" title="Calculer les disques pour cette charge">${i + 1}</div>
                    <div class="input-group">
                        <input type="number" inputmode="decimal" step="0.5" placeholder="Poids" value="${escapeHTML(set.kg)}" oninput="updateInput('${safeExId}', ${i}, 'kg', this.value)">
                        <span>KG</span>
                    </div>
                    <div class="input-group">
                        <input type="number" inputmode="numeric" placeholder="Reps" value="${escapeHTML(set.reps)}" oninput="updateInput('${safeExId}', ${i}, 'reps', this.value)">
                        <span>REPS</span>
                    </div>
                    <button class="btn-check ${checkedClass}" onclick="toggleCheck('${safeExId}', ${i})">
                        ${checkIcon}
                    </button>
                    <button class="btn-remove-set" onclick="deleteSet('${safeExId}', ${i})" title="Supprimer cette série">
                        <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
                            <line x1="18" y1="6" x2="6" y2="18"></line>
                            <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                    </button>
                </div>
                <div class="set-prev-hint">
                    <div class="hint-spacer-num"></div>
                    <div class="hint-col-kg">
                        ${prevText}
                        ${prBadge}
                    </div>
                    <div class="hint-col-reps">
                        <button class="btn-step-rep minus" onclick="stepInput('${safeExId}', ${i}, 'reps', -1)" title="Retirer 1 répétition">-1 rep</button>
                        <button class="btn-step-rep plus" onclick="stepInput('${safeExId}', ${i}, 'reps', 1)" title="Ajouter 1 répétition">+1 rep</button>
                    </div>
                    <div class="hint-spacer-actions"></div>
                </div>
            </div>
        `;
    });

    container.innerHTML = html;
}

window.saveWorkout = function () {
    const hasAnyChecked = Object.values(currentWorkoutData).some(
        sets => Array.isArray(sets) && sets.some(s => s.checked)
    );
    if (!hasAnyChecked) {
        showToast('Validez au moins une série avant de sauvegarder');
        return;
    }

    const duration = stopSessionTimer();
    setWakeLock(false);
    closeTimer();

    const exerciseNames = {};
    const sessionSource = activeSessionExercises.length > 0
        ? activeSessionExercises
        : (getProgExo(activeWorkoutDay.id) || []);
    sessionSource.forEach(ex => {
        exerciseNames[ex.id] = ex.name;
    });

    const supersetGroups = {};
    groupExercisesForRender(sessionSource).forEach(block => {
        if (block.type === 'superset') {
            block.items.forEach(item => {
                supersetGroups[item.ex.id] = block.label;
            });
        }
    });

    const newEntry = {
        id: Date.now(),
        date: Date.now(),
        dayId: activeWorkoutDay.id,
        dayName: activeWorkoutDay.name,
        duration: duration,
        exerciseNames: exerciseNames,
        data: currentWorkoutData
    };
    if (Object.keys(supersetGroups).length > 0) {
        newEntry.supersetGroups = supersetGroups;
    }

    historyData.push(newEntry);
    localStorage.setItem(getKey('my_workout_history'), JSON.stringify(historyData));

    // Fusion par exercice pour préserver les charges de référence d'un exercice temporairement remplacé
    const refWeights = safeJSONParse(localStorage.getItem(getKey('my_reference_weights')), {});
    const dayRefs = { ...(refWeights[activeWorkoutDay.id] || {}) };
    Object.entries(currentWorkoutData).forEach(([exId, sets]) => {
        dayRefs[exId] = sets;
    });
    refWeights[activeWorkoutDay.id] = dayRefs;
    localStorage.setItem(getKey('my_reference_weights'), JSON.stringify(refWeights));

    clearDraft();
    showToast();
    switchView('home');
};

// Timer de Repos basé sur l'horloge système (résistant à la mise en veille mobile)
let timerInterval = null;
let timerSeconds = 0;
let timerTotalSeconds = 90;
let timerEndTime = null;
let isTimerRunning = false;

const timerBar = document.getElementById('timer-bar');
const timerDisplay = document.getElementById('timer-display');
const timerToggleBtn = document.getElementById('timer-toggle-btn');

function updateTimerDisplay() {
    const m = Math.floor(timerSeconds / 60).toString().padStart(2, '0');
    const s = (timerSeconds % 60).toString().padStart(2, '0');
    if (timerDisplay) timerDisplay.textContent = `${m}:${s}`;
    const fill = document.getElementById('timer-progress-fill');
    if (fill && timerTotalSeconds > 0) {
        const pct = Math.max(0, Math.min(100, (timerSeconds / timerTotalSeconds) * 100));
        fill.style.width = `${pct}%`;
    }
}

// Fonction utilitaire pour générer le WAV du double bip en mémoire
function createDoubleBeepURI() {
    const sampleRate = 44100;
    const duration1 = 0.1; // Bip 1
    const silence = 0.05;  // Espace
    const duration2 = 0.1; // Bip 2
    const totalDuration = duration1 + silence + duration2;
    const totalSamples = Math.floor(sampleRate * totalDuration);
    
    const buffer = new ArrayBuffer(44 + totalSamples * 2);
    const view = new DataView(buffer);
    
    const writeString = (offset, string) => {
        for (let i = 0; i < string.length; i++) {
            view.setUint8(offset + i, string.charCodeAt(i));
        }
    };
    
    writeString(0, 'RIFF');
    view.setUint32(4, 36 + totalSamples * 2, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true); 
    view.setUint16(20, 1, true); 
    view.setUint16(22, 1, true); 
    view.setUint32(24, sampleRate, true); 
    view.setUint32(28, sampleRate * 2, true); 
    view.setUint16(32, 2, true); 
    view.setUint16(34, 16, true); 
    writeString(36, 'data');
    view.setUint32(40, totalSamples * 2, true);
    
    let offset = 44;
    const period = sampleRate / 1000; // 1000Hz
    
    for (let i = 0; i < totalSamples; i++) {
        const t = i / sampleRate;
        let amplitude = 0;
        
        if ((t >= 0 && t < duration1) || (t >= duration1 + silence && t < totalDuration)) {
            amplitude = (i % period) < (period / 2) ? 1 : -1;
            amplitude *= 0.3; // Volume à 30%
        }
        
        view.setInt16(offset, amplitude * 32767, true);
        offset += 2;
    }
    
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return 'data:audio/wav;base64,' + btoa(binary);
}

// Généré une seule fois au chargement
const DOUBLE_BEEP_URI = createDoubleBeepURI();

function playBeep() {
    try {
        const audio = new Audio(DOUBLE_BEEP_URI);
        audio.play().catch(e => console.warn("Lecture audio bloquée par iOS :", e));
    } catch (e) {
        console.warn("Audio non supporté");
    }
}

function tickRestTimer() {
    if (!isTimerRunning || !timerEndTime) return;
    const remaining = Math.ceil((timerEndTime - Date.now()) / 1000);
    if (remaining <= 0) {
        timerSeconds = 0;
        timerEndTime = null;
        clearInterval(timerInterval);
        timerInterval = null;
        isTimerRunning = false;
        if (timerBar) timerBar.classList.add('hidden');
        if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
        playBeep();
        updateTimerDisplay();
        updateTimerToggleIcon();
    } else {
        timerSeconds = remaining;
        updateTimerDisplay();
    }
}

window.startTimer = function (seconds) {
    timerSeconds = seconds;
    timerTotalSeconds = Math.max(seconds, 1);
    timerEndTime = Date.now() + seconds * 1000;
    isTimerRunning = true;
    if (timerBar) timerBar.classList.remove('hidden');
    updateTimerDisplay();
    updateTimerToggleIcon();

    clearInterval(timerInterval);
    timerInterval = setInterval(tickRestTimer, 250);
};

window.adjustTimer = function (seconds) {
    if (isTimerRunning && timerEndTime) {
        timerEndTime += seconds * 1000;
        timerSeconds = Math.max(0, Math.ceil((timerEndTime - Date.now()) / 1000));
        if (timerSeconds <= 0) {
            tickRestTimer();
            return;
        }
    } else {
        timerSeconds = Math.max(0, timerSeconds + seconds);
        updateTimerToggleIcon();
    }
    if (timerSeconds > timerTotalSeconds) timerTotalSeconds = timerSeconds;
    updateTimerDisplay();
};

window.toggleTimer = function () {
    if (isTimerRunning) {
        if (timerEndTime) {
            timerSeconds = Math.max(0, Math.ceil((timerEndTime - Date.now()) / 1000));
        }
        isTimerRunning = false;
        timerEndTime = null;
        clearInterval(timerInterval);
        timerInterval = null;
    } else if (timerSeconds > 0) {
        isTimerRunning = true;
        timerEndTime = Date.now() + timerSeconds * 1000;
        clearInterval(timerInterval);
        timerInterval = setInterval(tickRestTimer, 250);
    }
    updateTimerToggleIcon();
};

function updateTimerToggleIcon() {
    if (!timerToggleBtn) return;
    if (isTimerRunning && timerSeconds > 0) {
        timerToggleBtn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>';
    } else {
        timerToggleBtn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>';
    }
}

window.closeTimer = function () {
    clearInterval(timerInterval);
    timerInterval = null;
    isTimerRunning = false;
    timerEndTime = null;
    if (timerBar) timerBar.classList.add('hidden');
};

