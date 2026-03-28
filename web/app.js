const state = {
  spec: null,
  maps: null,
  answers: {},
  currentPromptId: null,
  loading: true,
  error: null,
};

const appEl = document.getElementById("app");
const sourceMetaEl = document.getElementById("source-meta");
const progressBarEl = document.getElementById("progress-bar");
const progressLabelEl = document.getElementById("progress-label");
const progressCountEl = document.getElementById("progress-count");
const pathCountEl = document.getElementById("path-count");
const answerSummaryEl = document.getElementById("answer-summary");
const caseSummaryEl = document.getElementById("case-summary");
const scopeNotesEl = document.getElementById("scope-notes");

const stageLabels = {
  entry: "Entry point",
  classification: "Classification",
  edge_case: "Edge case",
};

const dateFormatter = new Intl.DateTimeFormat("en-CH", {
  dateStyle: "long",
  timeZone: "UTC",
});

document.addEventListener("click", handleClick);
document.addEventListener("submit", handleSubmit);
document.addEventListener("keydown", handleKeydown);
document.addEventListener("input", handleSearchInput);

void init();

async function init() {
  try {
    const response = await fetch("/api/spec", { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`Failed to load spec (${response.status})`);
    }

    const spec = await response.json();
    state.spec = spec;
    state.maps = buildMaps(spec);
    syncCurrentPrompt();
  } catch (error) {
    state.error = error instanceof Error ? error.message : String(error);
  } finally {
    state.loading = false;
    render();
  }
}

function buildMaps(spec) {
  return {
    factsById: indexById(spec.facts),
    promptsById: indexById(spec.prompts),
    casesById: indexById(spec.legal_cases),
    deadlinesById: indexById(spec.candidate_deadlines),
    calendarsById: indexById(spec.calendar_profiles),
    triggersById: indexById(spec.trigger_types),
  };
}

function indexById(items) {
  return Object.fromEntries(items.map((item) => [item.id, item]));
}

function hasAnswer(source, factId) {
  return (
    Object.prototype.hasOwnProperty.call(source, factId) &&
    source[factId] !== "" &&
    source[factId] !== null &&
    source[factId] !== undefined
  );
}

function evaluateEntry(entry, answers) {
  if (!hasAnswer(answers, entry.fact)) {
    return null;
  }

  const value = answers[entry.fact];
  if (Object.prototype.hasOwnProperty.call(entry, "eq")) {
    return value === entry.eq;
  }
  if (Array.isArray(entry.in)) {
    return entry.in.includes(value);
  }
  return null;
}

function evaluateCondition(condition, answers) {
  if (!condition) {
    return true;
  }

  if (Array.isArray(condition.all)) {
    let hasUnknown = false;
    for (const entry of condition.all) {
      const result = evaluateEntry(entry, answers);
      if (result === false) {
        return false;
      }
      if (result === null) {
        hasUnknown = true;
      }
    }
    return hasUnknown ? null : true;
  }

  if (Array.isArray(condition.any)) {
    let hasUnknown = false;
    for (const entry of condition.any) {
      const result = evaluateEntry(entry, answers);
      if (result === true) {
        return true;
      }
      if (result === null) {
        hasUnknown = true;
      }
    }
    return hasUnknown ? null : false;
  }

  return true;
}

function getSupplementalPromptIds(spec, answers) {
  const promptIds = new Set();
  const triggerType = answers.trigger_type;
  if (!triggerType) {
    return promptIds;
  }

  const activeCaseIds = [];
  for (const legalCase of spec.legal_cases) {
    if (!legalCase.trigger_types.includes(triggerType)) {
      continue;
    }

    const caseFilterResult = legalCase.case_filter
      ? evaluateCondition(legalCase.case_filter, answers)
      : true;

    if (legalCase.case_filter && caseFilterResult !== true) {
      continue;
    }

    activeCaseIds.push(legalCase.id);
    for (const promptId of legalCase.classification_prompt_ids || []) {
      promptIds.add(promptId);
    }
  }

  for (const deadline of spec.candidate_deadlines) {
    const belongsToActiveCase = (deadline.legal_case_ids || []).some((caseId) =>
      activeCaseIds.includes(caseId)
    );
    if (!belongsToActiveCase) {
      continue;
    }

    const appliesResult = deadline.applies_if
      ? evaluateCondition(deadline.applies_if, answers)
      : true;

    if (deadline.applies_if && appliesResult !== true) {
      continue;
    }

    for (const promptId of deadline.edge_case_prompt_ids || []) {
      promptIds.add(promptId);
    }
  }

  return promptIds;
}

function getVisiblePrompts(spec, answers) {
  const supplementalPromptIds = getSupplementalPromptIds(spec, answers);
  return spec.prompts.filter((prompt) => {
    if (!prompt.show_if) {
      return true;
    }

    if (evaluateCondition(prompt.show_if, answers) === true) {
      return true;
    }

    return supplementalPromptIds.has(prompt.id);
  });
}

function pruneHiddenAnswers() {
  if (!state.spec) {
    return;
  }

  let changed = true;
  while (changed) {
    changed = false;
    const visiblePromptIds = new Set(
      getVisiblePrompts(state.spec, state.answers).map((prompt) => prompt.id)
    );

    for (const promptId of Object.keys(state.answers)) {
      if (!state.maps.promptsById[promptId]) {
        continue;
      }

      if (!visiblePromptIds.has(promptId)) {
        delete state.answers[promptId];
        changed = true;
      }
    }
  }
}

function syncCurrentPrompt(preferredPromptId = null) {
  if (!state.spec) {
    state.currentPromptId = null;
    return;
  }

  pruneHiddenAnswers();

  const visiblePrompts = getVisiblePrompts(state.spec, state.answers);
  const visibleIds = new Set(visiblePrompts.map((prompt) => prompt.id));

  if (preferredPromptId && visibleIds.has(preferredPromptId)) {
    state.currentPromptId = preferredPromptId;
    return;
  }

  if (state.currentPromptId && visibleIds.has(state.currentPromptId)) {
    return;
  }

  const nextPrompt = visiblePrompts.find((prompt) => !hasAnswer(state.answers, prompt.id));
  state.currentPromptId = nextPrompt ? nextPrompt.id : null;
}

function coerceAnswer(promptId, rawValue) {
  const prompt = state.maps.promptsById[promptId];
  const fact = state.maps.factsById[promptId];
  const factType = fact ? fact.type : prompt.type;

  if (prompt.type === "boolean") {
    return rawValue === true || rawValue === "true";
  }

  if (prompt.type === "date") {
    return String(rawValue);
  }

  if (factType === "integer" || prompt.type === "number") {
    return Number(rawValue);
  }

  return rawValue;
}

function setAnswer(promptId, rawValue) {
  state.answers[promptId] = coerceAnswer(promptId, rawValue);
  pruneHiddenAnswers();

  const visiblePrompts = getVisiblePrompts(state.spec, state.answers);
  const currentIndex = visiblePrompts.findIndex((prompt) => prompt.id === promptId);
  const nextPrompt = visiblePrompts
    .slice(currentIndex + 1)
    .find((prompt) => !hasAnswer(state.answers, prompt.id));
  const firstUnanswered = visiblePrompts.find((prompt) => !hasAnswer(state.answers, prompt.id));

  state.currentPromptId = nextPrompt ? nextPrompt.id : firstUnanswered ? firstUnanswered.id : null;
  render();
}

function goBack() {
  const visiblePrompts = getVisiblePrompts(state.spec, state.answers);
  if (visiblePrompts.length === 0) {
    return;
  }

  if (!state.currentPromptId) {
    state.currentPromptId = visiblePrompts[visiblePrompts.length - 1].id;
    render();
    return;
  }

  const currentIndex = visiblePrompts.findIndex((prompt) => prompt.id === state.currentPromptId);
  if (currentIndex > 0) {
    state.currentPromptId = visiblePrompts[currentIndex - 1].id;
    render();
  }
}

function restartQuiz() {
  state.answers = {};
  state.currentPromptId = "trigger_type";
  render();
}

function jumpToPrompt(promptId) {
  syncCurrentPrompt(promptId);
  render();
}

function getActiveCases(spec, answers) {
  const triggerType = answers.trigger_type;
  if (!triggerType) {
    return [];
  }

  return spec.legal_cases.filter((legalCase) => {
    if (!legalCase.trigger_types.includes(triggerType)) {
      return false;
    }

    const result = legalCase.case_filter
      ? evaluateCondition(legalCase.case_filter, answers)
      : true;

    return result !== false;
  });
}

function getMatchedCases(spec, answers) {
  const triggerType = answers.trigger_type;
  if (!triggerType) {
    return [];
  }

  return spec.legal_cases.filter((legalCase) => {
    if (!legalCase.trigger_types.includes(triggerType)) {
      return false;
    }

    if (legalCase.case_filter && evaluateCondition(legalCase.case_filter, answers) !== true) {
      return false;
    }

    return (legalCase.classification_prompt_ids || []).every((promptId) =>
      hasAnswer(answers, promptId)
    );
  });
}

function getMatchedDeadlines(spec, answers, matchedCases) {
  if (matchedCases.length === 0) {
    return [];
  }

  const matchedCaseIds = new Set(matchedCases.map((legalCase) => legalCase.id));
  return spec.candidate_deadlines.filter((deadline) => {
    const belongsToMatchedCase = (deadline.legal_case_ids || []).some((caseId) =>
      matchedCaseIds.has(caseId)
    );
    if (!belongsToMatchedCase) {
      return false;
    }

    if (deadline.applies_if && evaluateCondition(deadline.applies_if, answers) !== true) {
      return false;
    }

    return true;
  });
}

function parseIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function formatDate(value) {
  const date = value instanceof Date ? value : parseIsoDate(value);
  return date ? dateFormatter.format(date) : "Unknown date";
}

function lastDayOfMonth(year, monthIndex) {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function addCalendarMonths(date, months) {
  const sourceYear = date.getUTCFullYear();
  const sourceMonth = date.getUTCMonth();
  const sourceDay = date.getUTCDate();
  const totalMonths = sourceMonth + months;
  const targetYear = sourceYear + Math.floor(totalMonths / 12);
  const normalizedMonth = ((totalMonths % 12) + 12) % 12;
  const targetDay = Math.min(sourceDay, lastDayOfMonth(targetYear, normalizedMonth));
  return new Date(Date.UTC(targetYear, normalizedMonth, targetDay));
}

function addCalendarYears(date, years) {
  if (Number.isInteger(years)) {
    return addCalendarMonths(date, years * 12);
  }
  return addCalendarMonths(date, Math.round(years * 12));
}

function addDays(date, days) {
  const DAY_IN_MS = 24 * 60 * 60 * 1000;
  return new Date(date.getTime() + days * DAY_IN_MS);
}

function addDuration(date, amount, unit) {
  if (unit === "days") {
    return addDays(date, amount);
  }
  if (unit === "weeks") {
    return addDays(date, amount * 7);
  }
  if (unit === "months") {
    return addCalendarMonths(date, amount);
  }
  if (unit === "years") {
    return addCalendarYears(date, amount);
  }
  throw new Error(`Unsupported duration unit: ${unit}`);
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function collectRequiredFacts(deadline) {
  const requiredFacts = new Set();

  if (deadline.base_date_fact) {
    requiredFacts.add(deadline.base_date_fact);
  }
  if (deadline.selected_duration_fact) {
    requiredFacts.add(deadline.selected_duration_fact);
  }

  if (deadline.formula) {
    const formula = deadline.formula;
    if (formula.source_fact) {
      requiredFacts.add(formula.source_fact);
    }
    if (formula.duration_source_fact) {
      requiredFacts.add(formula.duration_source_fact);
    }
    if (formula.original_duration_source_fact) {
      requiredFacts.add(formula.original_duration_source_fact);
    }
  }

  return [...requiredFacts];
}

function explainMissingFacts(factIds) {
  return factIds.map((factId) => {
    const prompt = state.maps.promptsById[factId];
    return prompt ? prompt.label : factId;
  });
}

function computeDeadline(deadline, answers) {
  const missingFacts = collectRequiredFacts(deadline).filter((factId) => !hasAnswer(answers, factId));
  if (missingFacts.length > 0) {
    return {
      status: "missing",
      detail: "The current YAML path needs additional answers before this rule can be computed.",
      missingFacts: explainMissingFacts(missingFacts),
    };
  }

  const baseDate = deadline.base_date_fact ? parseIsoDate(answers[deadline.base_date_fact]) : null;

  switch (deadline.deadline_kind) {
    case "fixed_duration": {
      const date = addDuration(baseDate, deadline.duration.amount, deadline.duration.unit);
      return {
        status: "ready",
        date,
        headline: formatDate(date),
        detail: `${deadline.duration.amount} ${deadline.duration.unit} from ${formatDate(baseDate)}`,
      };
    }

    case "variable_duration": {
      const amount = Number(answers[deadline.selected_duration_fact]);
      const unit = deadline.duration_range.unit;
      const date = addDuration(baseDate, amount, unit);
      return {
        status: "ready",
        date,
        headline: formatDate(date),
        detail: `${amount} ${unit} selected in the questionnaire, counted from ${formatDate(
          baseDate
        )}`,
      };
    }

    case "immediate":
      return {
        status: "ready",
        date: baseDate,
        headline: formatDate(baseDate),
        detail: `Immediate effect on the same day as ${formatDate(baseDate)}`,
      };

    case "cutoff_event":
      return {
        status: "ready",
        date: baseDate,
        headline: `Before ${formatDate(baseDate)}`,
        detail: `Cutoff tied to the event date entered in the flow`,
      };

    case "floor_date":
      return {
        status: "ready",
        date: baseDate,
        headline: formatDate(baseDate),
        detail: `This rule runs until at least ${formatDate(baseDate)}`,
      };

    case "review_cycle": {
      const date = addDuration(
        baseDate,
        deadline.review_schedule.interval,
        deadline.review_schedule.unit
      );
      return {
        status: "ready",
        date,
        headline: formatDate(date),
        detail: `Next review interval after the last review on ${formatDate(baseDate)}`,
      };
    }

    case "mixed_review_cycle": {
      const subsequent = deadline.review_schedule.subsequent_interval;
      if (subsequent) {
        const date = addDuration(baseDate, subsequent.amount, subsequent.unit);
        return {
          status: "ready",
          date,
          headline: formatDate(date),
          detail: `Recurring review interval after the last review on ${formatDate(baseDate)}`,
        };
      }

      if (deadline.review_schedule.first_review_after) {
        const date = addDuration(
          baseDate,
          deadline.review_schedule.first_review_after.amount,
          deadline.review_schedule.first_review_after.unit
        );
        return {
          status: "ready",
          date,
          headline: formatDate(date),
          detail: `First review interval counted from ${formatDate(baseDate)}`,
        };
      }

      return {
        status: "unsupported",
        detail: "This mixed review cycle needs a first-review event that is not yet modeled in the UI.",
      };
    }

    case "extension_cap": {
      const formula = deadline.formula;
      const sourceYears = Number(answers[formula.source_fact]);
      const monthsToAdd = Math.round((sourceYears * 12 * formula.numerator) / formula.denominator);
      const date = addCalendarMonths(baseDate, monthsToAdd);
      return {
        status: "ready",
        date,
        headline: formatDate(date),
        detail: `Maximum extension of ${monthsToAdd} months from ${formatDate(baseDate)}`,
      };
    }

    case "formula":
      return computeFormula(deadline, answers, baseDate);

    default:
      return {
        status: "unsupported",
        detail: `Unsupported deadline kind: ${deadline.deadline_kind}`,
      };
  }
}

function computeFormula(deadline, answers, baseDate) {
  const formula = deadline.formula;

  switch (formula.type) {
    case "fraction_of_original_duration": {
      const sourceYears = Number(answers[formula.source_fact]);
      const monthsToAdd = Math.round((sourceYears * 12 * formula.numerator) / formula.denominator);
      const date = addCalendarMonths(baseDate, monthsToAdd);
      return {
        status: "ready",
        date,
        headline: formatDate(date),
        detail: `Half-period cap counted from ${formatDate(baseDate)}`,
      };
    }

    case "served_fraction_with_floor": {
      const totalDays = Number(answers[formula.duration_source_fact]);
      const thresholdDays = Math.max(
        Math.ceil(totalDays * formula.served_fraction),
        formula.minimum.amount
      );
      const date = addDays(baseDate, thresholdDays);
      return {
        status: "ready",
        date,
        headline: formatDate(date),
        detail: `${thresholdDays} days from ${formatDate(baseDate)} after applying the statutory fraction`,
      };
    }

    case "remaining_sentence_with_min_max": {
      const remainingDays = Number(answers[formula.duration_source_fact]);
      const clampedDays = clamp(remainingDays, formula.minimum.amount, formula.maximum.amount);
      const date = addDays(baseDate, clampedDays);
      return {
        status: "ready",
        date,
        headline: formatDate(date),
        detail: `${clampedDays} days from ${formatDate(baseDate)} after statutory min/max caps`,
      };
    }

    case "end_of_original_probation_plus_duration": {
      const originalYears = Number(answers[formula.original_duration_source_fact]);
      const probationEnd = addCalendarYears(baseDate, originalYears);
      const date = addDuration(probationEnd, formula.duration.amount, formula.duration.unit);
      return {
        status: "ready",
        date,
        headline: formatDate(date),
        detail: `Original probation end plus ${formula.duration.amount} ${formula.duration.unit}`,
      };
    }

    case "earliest_of_two_statutory_thresholds": {
      const isLifeSentence = answers.is_life_sentence === true;
      const measureKind = answers.measure_kind;

      if (isLifeSentence || measureKind === "life_internment") {
        const lifeThreshold = formula.thresholds.find((threshold) => threshold.when === "life_sentence");
        const date = addDuration(baseDate, lifeThreshold.amount, lifeThreshold.unit);
        return {
          status: "ready",
          date,
          headline: formatDate(date),
          detail: `${lifeThreshold.amount} ${lifeThreshold.unit} from ${formatDate(
            baseDate
          )} for the life-sentence threshold`,
        };
      }

      return {
        status: "unsupported",
        detail:
          "This formula also needs the preceding sentence duration to calculate the two-thirds threshold.",
      };
    }

    default:
      return {
        status: "unsupported",
        detail: `Unsupported formula type: ${formula.type}`,
      };
  }
}

function buildOutcomeCards() {
  const matchedCases = getMatchedCases(state.spec, state.answers);
  const deadlines = getMatchedDeadlines(state.spec, state.answers, matchedCases);

  return deadlines.map((deadline) => {
    const matchingCaseTitles = matchedCases
      .filter((legalCase) => (deadline.legal_case_ids || []).includes(legalCase.id))
      .map((legalCase) => legalCase.title);

    const outcome = computeDeadline(deadline, state.answers);
    const calendar = state.maps.calendarsById[deadline.calendar_profile];

    return {
      deadline,
      outcome,
      matchingCaseTitles,
      calendar,
    };
  });
}

function formatAnswer(prompt, value) {
  if (prompt.type === "boolean") {
    return value ? "Yes" : "No";
  }

  if (prompt.type === "date") {
    return formatDate(value);
  }

  if (prompt.type === "single_choice") {
    const option = (prompt.options || []).find((entry) => {
      if (typeof value === "number") {
        return Number(entry.value) === value;
      }
      return entry.value === value;
    });
    return option ? option.label : String(value);
  }

  return String(value);
}

function renderSidebar() {
  if (state.loading) {
    sourceMetaEl.textContent = "Loading source metadata...";
    progressCountEl.textContent = "0 / 0";
    progressBarEl.style.width = "0%";
    progressLabelEl.textContent = "Loading the rule graph...";
    return;
  }

  if (state.error) {
    sourceMetaEl.textContent = "The quiz could not read the YAML spec.";
    progressCountEl.textContent = "Error";
    progressBarEl.style.width = "0%";
    progressLabelEl.textContent = state.error;
    return;
  }

  const { source_document: sourceDocument, scope_notes: scopeNotes } = state.spec;
  sourceMetaEl.innerHTML = `
    <strong>${sourceDocument.title}</strong><br />
    ${sourceDocument.citation} · state date ${sourceDocument.state_date}
  `;

  scopeNotesEl.innerHTML = scopeNotes.map((note) => `<li>${escapeHtml(note)}</li>`).join("");

  const visiblePrompts = getVisiblePrompts(state.spec, state.answers);
  const answeredVisibleCount = visiblePrompts.filter((prompt) => hasAnswer(state.answers, prompt.id)).length;
  const progress = visiblePrompts.length === 0 ? 0 : Math.round((answeredVisibleCount / visiblePrompts.length) * 100);

  progressCountEl.textContent = `${answeredVisibleCount} / ${visiblePrompts.length}`;
  progressBarEl.style.width = `${progress}%`;
  progressLabelEl.textContent = state.currentPromptId
    ? "The path adapts after every answer, so the remaining question count can change."
    : "This branch is fully answered. Review the matching rules and computed outputs.";

  const answeredPrompts = visiblePrompts.filter((prompt) => hasAnswer(state.answers, prompt.id));
  pathCountEl.textContent = `${answeredPrompts.length} answer${answeredPrompts.length === 1 ? "" : "s"}`;

  answerSummaryEl.innerHTML =
    answeredPrompts.length === 0
      ? `<p class="empty-copy">Answers will appear here as the path narrows.</p>`
      : answeredPrompts
          .map((prompt) => {
            const value = formatAnswer(prompt, state.answers[prompt.id]);
            return `
              <button class="summary-button" data-action="jump" data-prompt-id="${prompt.id}">
                <span class="summary-label">${escapeHtml(prompt.label)}</span>
                <span class="summary-value">${escapeHtml(value)}</span>
              </button>
            `;
          })
          .join("");

  const activeCases = getActiveCases(state.spec, state.answers);
  caseSummaryEl.innerHTML =
    activeCases.length === 0
      ? `<span class="tag subdued">Choose a timing problem to begin.</span>`
      : activeCases
          .slice(0, 6)
          .map((legalCase) => `<span class="tag">${escapeHtml(legalCase.title)}</span>`)
          .join("");
}

function renderLoading() {
  appEl.innerHTML = `
    <section class="panel-card loading-panel fade-up">
      <span class="stage-pill">Loading</span>
      <h2>Preparing the questionnaire graph.</h2>
      <p class="question-copy">
        The interface is reading the YAML structure, resolving prompt dependencies, and
        turning it into a one-question-at-a-time flow.
      </p>
    </section>
  `;
}

function renderError() {
  appEl.innerHTML = `
    <section class="panel-card error-panel fade-up">
      <span class="result-pill">Spec error</span>
      <h2>The quiz could not load the YAML spec.</h2>
      <p class="question-copy">${escapeHtml(state.error)}</p>
      <div class="button-row">
        <button class="primary-button" data-action="retry">Try again</button>
      </div>
    </section>
  `;
}

function renderQuestion(prompt) {
  const visiblePrompts = getVisiblePrompts(state.spec, state.answers);
  const promptIndex = visiblePrompts.findIndex((entry) => entry.id === prompt.id);
  const shortcutCopy =
    prompt.type === "single_choice" || prompt.type === "boolean"
      ? "Use shortcut keys for fast selection."
      : "Press Enter to continue.";

  appEl.innerHTML = `
    <section class="panel-card fade-up">
      <div class="question-header">
        <div class="question-meta">
          <span class="stage-pill">${escapeHtml(stageLabels[prompt.stage] || "Prompt")}</span>
          <h2 class="question-title">${escapeHtml(prompt.label)}</h2>
          <p class="question-copy">
            This screen is generated directly from the YAML prompt schema and the currently
            reachable legal paths.
          </p>
        </div>
        <span class="shortcut-pill">Question ${promptIndex + 1} of ${visiblePrompts.length}</span>
      </div>

      <div class="question-body">
        ${renderPromptControl(prompt)}
      </div>

      <div class="button-row">
        <button class="secondary-button" data-action="back">Back</button>
        <button class="ghost-button" data-action="restart">Start over</button>
        <span class="form-hint">${escapeHtml(shortcutCopy)}</span>
      </div>
    </section>
  `;
}

function renderPromptControl(prompt) {
  if (prompt.type === "single_choice") {
    const options = prompt.options || [];
    const showSearch = options.length >= 5;
    return `
      ${showSearch ? '<input class="search-field" id="option-search" type="text" placeholder="Filter options\u2026" autocomplete="off" />' : ""}
      <div class="option-grid" id="option-grid">
        ${options
          .map((option, index) => {
            const currentValue = state.answers[prompt.id];
            const isActive =
              currentValue !== undefined &&
              (currentValue === option.value || Number(option.value) === currentValue);
            return `
              <button
                class="option-button ${isActive ? "active" : ""}"
                data-action="answer-option"
                data-prompt-id="${prompt.id}"
                data-value="${escapeAttribute(option.value)}"
              >
                <span class="option-index">${shortcutLabel(index)}</span>
                <span class="option-label">${escapeHtml(option.label)}</span>
                <span class="option-arrow">→</span>
              </button>
            `;
          })
          .join("")}
      </div>
    `;
  }

  if (prompt.type === "boolean") {
    const currentValue = state.answers[prompt.id];
    const options = [
      { value: "true", label: "Yes" },
      { value: "false", label: "No" },
    ];
    return `
      <div class="option-grid">
        ${options
          .map((option, index) => {
            const isActive = String(currentValue) === option.value;
            return `
              <button
                class="option-button ${isActive ? "active" : ""}"
                data-action="answer-option"
                data-prompt-id="${prompt.id}"
                data-value="${option.value}"
              >
                <span class="option-index">${shortcutLabel(index)}</span>
                <span class="option-label">${option.label}</span>
                <span class="option-arrow">→</span>
              </button>
            `;
          })
          .join("")}
      </div>
    `;
  }

  const currentValue = hasAnswer(state.answers, prompt.id) ? state.answers[prompt.id] : "";
  const inputType = prompt.type === "date" ? "date" : "number";
  const step = prompt.type === "date" ? "" : 'step="1" min="0"';
  const buttonLabel = prompt.type === "date" ? "Continue with date" : "Continue with number";

  return `
    <form class="input-form" data-action="submit-input" data-prompt-id="${prompt.id}">
      <input
        class="input-field"
        name="value"
        type="${inputType}"
        value="${escapeAttribute(String(currentValue))}"
        ${step}
        required
      />
      <div class="button-row">
        <button class="primary-button" type="submit">${buttonLabel}</button>
      </div>
      <p class="form-hint">The engine stores the answer under the fact id <strong>${escapeHtml(
        prompt.id
      )}</strong>.</p>
    </form>
  `;
}

function renderResults() {
  const outcomeCards = buildOutcomeCards();
  const readyCards = outcomeCards.filter((entry) => entry.outcome.status === "ready");
  const warningCards = outcomeCards.filter((entry) => entry.outcome.status !== "ready");

  const resultsMarkup =
    readyCards.length === 0
      ? `
        <section class="warning-card">
          <span class="result-pill">No concrete date</span>
          <h3>The current branch did not resolve to a computable deadline.</h3>
          <p class="warning-copy">
            This usually means the YAML still needs an extra fact, or the matching branch only
            expresses a legal cutoff without enough date inputs to calculate it.
          </p>
        </section>
      `
      : readyCards
          .map(({ deadline, outcome, matchingCaseTitles, calendar }) => {
            const notes = deadline.notes || [];
            const sources = deadline.sources || [];
            return `
              <article class="result-card">
                <div class="result-header">
                  <span class="result-pill">${escapeHtml(deadline.title)}</span>
                  <span class="case-pill">${escapeHtml(matchingCaseTitles.join(" · "))}</span>
                </div>
                <div>
                  <p class="result-date">${escapeHtml(outcome.headline)}</p>
                  <p class="result-detail">${escapeHtml(outcome.detail)}</p>
                </div>
                <p class="result-copy">${escapeHtml(deadline.explanation_template)}</p>
                ${
                  calendar
                    ? `<div class="result-section">
                         <h3>Counting profile</h3>
                         <p class="result-copy">${escapeHtml(calendar.title)}</p>
                       </div>`
                    : ""
                }
                ${
                  sources.length
                    ? `<div class="result-section">
                         <h3>Sources</h3>
                         <ul class="source-list">
                           ${sources
                             .map(
                               (source) =>
                                 `<li>${escapeHtml(source.citation || source.type)}</li>`
                             )
                             .join("")}
                         </ul>
                       </div>`
                    : ""
                }
                ${
                  notes.length
                    ? `<div class="result-section">
                         <h3>Notes</h3>
                         <ul class="note-list">
                           ${notes.map((note) => `<li>${escapeHtml(note)}</li>`).join("")}
                         </ul>
                       </div>`
                    : ""
                }
              </article>
            `;
          })
          .join("");

  const warningsMarkup = warningCards
    .map(({ deadline, outcome, matchingCaseTitles }) => {
      const missingFacts = outcome.missingFacts || [];
      return `
        <section class="warning-card">
          <div class="result-header">
            <span class="result-pill">Needs more modeling</span>
            <span class="case-pill">${escapeHtml(matchingCaseTitles.join(" · "))}</span>
          </div>
          <h3>${escapeHtml(deadline.title)}</h3>
          <p class="warning-copy">${escapeHtml(outcome.detail)}</p>
          ${
            missingFacts.length
              ? `<ul class="warning-list">
                   ${missingFacts.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
                 </ul>`
              : ""
          }
        </section>
      `;
    })
    .join("");

  appEl.innerHTML = `
    <section class="panel-card result-view fade-up">
      <div class="result-hero">
        <span class="stage-pill">Result</span>
        <h2>Here is the computed path for this branch.</h2>
        <p class="question-copy">
          Each card is derived from the matching legal case, candidate deadline, and calendar
          profile in the YAML spec.
        </p>
      </div>

      <div class="result-grid">
        ${resultsMarkup}
        ${warningsMarkup}
      </div>

      <section class="disclaimer-card">
        <h3>Informational only</h3>
        <p class="disclaimer-copy">
          This prototype is an explainable rules UI. It helps structure the analysis, but it is
          not legal advice and it still depends on the quality and completeness of the encoded
          rules.
        </p>
      </section>

      <div class="button-row">
        <button class="secondary-button" data-action="back">Review answers</button>
        <button class="ghost-button" data-action="restart">Start over</button>
      </div>
    </section>
  `;
}

function render() {
  renderSidebar();

  if (state.loading) {
    renderLoading();
    return;
  }

  if (state.error) {
    renderError();
    return;
  }

  syncCurrentPrompt();
  const currentPrompt = state.currentPromptId
    ? state.maps.promptsById[state.currentPromptId]
    : null;

  if (currentPrompt) {
    renderQuestion(currentPrompt);
    const searchField = document.getElementById("option-search");
    if (searchField) {
      searchField.focus();
    }
    return;
  }

  renderResults();
}

function handleClick(event) {
  const button = event.target.closest("[data-action]");
  if (!button) {
    return;
  }

  const { action } = button.dataset;

  if (action === "answer-option") {
    setAnswer(button.dataset.promptId, button.dataset.value);
    return;
  }

  if (action === "back") {
    goBack();
    return;
  }

  if (action === "restart") {
    restartQuiz();
    return;
  }

  if (action === "jump") {
    jumpToPrompt(button.dataset.promptId);
    return;
  }

  if (action === "retry") {
    state.loading = true;
    state.error = null;
    render();
    void init();
  }
}

function handleSubmit(event) {
  const form = event.target.closest('[data-action="submit-input"]');
  if (!form) {
    return;
  }

  event.preventDefault();

  const promptId = form.dataset.promptId;
  const formData = new FormData(form);
  const value = formData.get("value");
  if (value === null || value === "") {
    return;
  }

  setAnswer(promptId, value);
}

function handleKeydown(event) {
  if (state.loading || state.error) {
    return;
  }

  const activeElement = document.activeElement;
  if (
    activeElement &&
    (activeElement.tagName === "INPUT" ||
      activeElement.tagName === "TEXTAREA" ||
      activeElement.tagName === "SELECT")
  ) {
    return;
  }

  const prompt = state.currentPromptId ? state.maps.promptsById[state.currentPromptId] : null;
  if (!prompt) {
    return;
  }

  if (prompt.type !== "single_choice" && prompt.type !== "boolean") {
    return;
  }

  const index = shortcutToIndex(event.key);
  if (index < 0) {
    return;
  }

  if (prompt.type === "boolean") {
    const booleanOptions = ["true", "false"];
    if (booleanOptions[index] !== undefined) {
      setAnswer(prompt.id, booleanOptions[index]);
    }
    return;
  }

  const grid = document.getElementById("option-grid");
  const visibleButtons = grid
    ? [...grid.querySelectorAll('.option-button')].filter((b) => b.style.display !== "none")
    : [];

  const button = visibleButtons[index];
  if (button) {
    setAnswer(button.dataset.promptId, button.dataset.value);
  }
}

function handleSearchInput(event) {
  if (!event.target.matches("#option-search")) {
    return;
  }

  const query = event.target.value.toLowerCase().trim();
  const grid = document.getElementById("option-grid");
  if (!grid) {
    return;
  }

  const buttons = grid.querySelectorAll(".option-button");
  let visibleIndex = 0;
  for (const button of buttons) {
    const label = button.querySelector(".option-label").textContent.toLowerCase();
    const visible = !query || label.includes(query);
    button.style.display = visible ? "" : "none";
    if (visible) {
      button.querySelector(".option-index").textContent = shortcutLabel(visibleIndex);
      visibleIndex++;
    }
  }
}

function shortcutLabel(index) {
  if (index < 9) return String(index + 1);
  return String.fromCharCode(97 + index - 9);
}

function shortcutToIndex(key) {
  if (/^[1-9]$/.test(key)) return Number(key) - 1;
  const code = key.toLowerCase().charCodeAt(0);
  if (code >= 97 && code <= 122) return 9 + code - 97;
  return -1;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function escapeAttribute(value) {
  return escapeHtml(value).replaceAll("'", "&#39;");
}
