import { reportError } from "../core/errors";
import type { Feature } from "../core/feature";
import { features } from "../core/features";
import { getSetting, isLocked, setSetting } from "../core/settings";
import { normalizeDomain, type SiteRules, siteRulesSetting } from "../core/site-rules";
import { t } from "../shared/i18n";
import type { Section } from "./sections";

export type Verdict = "allow" | "block";
export type Validation = { ok: true; value: string } | { ok: false; reason: string };

export const siteRuleFeatures = (all: Feature[]) => all.filter((f) => f.siteRules);

/** Checks typed input. `editing` is the domain being edited, which is not a duplicate of itself. */
export function validateDomainPattern(
  input: string,
  existing: SiteRules,
  editing?: string,
): Validation {
  const text = input.trim();
  if (!text) return { ok: false, reason: t("domainMissing") };
  // Only a bare domain is stored; a scheme, path, port or user name would be dropped silently.
  if (/[/?#@:\s]/.test(text)) {
    return { ok: false, reason: t("domainOnly") };
  }
  const value = normalizeDomain(text);
  if (!value) return { ok: false, reason: t("domainInvalid") };
  if (value !== editing && Object.hasOwn(existing, value)) {
    return { ok: false, reason: t("domainTaken") };
  }
  return { ok: true, value };
}

export const withoutRule = (rules: SiteRules, domain: string): SiteRules =>
  Object.fromEntries(Object.entries(rules).filter(([d]) => d !== domain));

const verdictLabel = (verdict: Verdict) => t(verdict === "allow" ? "ruleAllowed" : "ruleBlocked");

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

/** The rule editor for each feature that checks site rules. */
export const siteRulesSection: Section = (main) => {
  const section = el("section");
  const editors = siteRuleFeatures(features).map((feature) => renderFeature(feature));
  section.append(
    el("h2", t("siteRules")),
    el("p", t("siteRulesIntro")),
    ...(editors.length ? editors : [el("p", t("siteRulesNone"))]),
  );
  main.append(section);
};

function renderFeature(feature: Feature): HTMLElement {
  const rule = siteRulesSetting(feature.id);
  const section = el("section");
  section.append(el("h3", feature.name));

  const status = el("p");
  status.setAttribute("role", "status");
  const list = el("ul");
  let editing: string | undefined;

  const idBase = `${feature.id}-rule`;
  const form = el("form", undefined, "setting");
  const domainLabel = el("label", t("domain"));
  const domain = el("input");
  domain.id = `${idBase}-domain`;
  domain.type = "text";
  domain.dir = "auto";
  domain.autocomplete = "off";
  domain.spellcheck = false;
  domainLabel.htmlFor = domain.id;
  const error = el("p", "", "field-error");
  error.id = `${idBase}-error`;
  const verdict = el("select");
  verdict.id = `${idBase}-verdict`;
  verdict.append(new Option(t("ruleAllow"), "allow"), new Option(t("ruleBlock"), "block"));
  const ruleLabel = el("label", t("ruleLabel"));
  ruleLabel.htmlFor = verdict.id;
  const submit = el("button", t("addRule"));
  submit.type = "submit";
  const cancel = el("button", t("cancel"));
  cancel.type = "button";
  cancel.hidden = true;
  form.append(domainLabel, " ", domain, " ", ruleLabel, " ", verdict, " ", submit, cancel, error);

  const showError = (message: string | undefined) => {
    error.textContent = message ?? "";
    if (message) {
      domain.setAttribute("aria-invalid", "true");
      domain.setAttribute("aria-describedby", error.id);
    } else {
      domain.removeAttribute("aria-invalid");
      domain.removeAttribute("aria-describedby");
    }
  };
  const resetForm = () => {
    editing = undefined;
    domain.value = "";
    verdict.value = "allow";
    submit.textContent = t("addRule");
    cancel.hidden = true;
    showError(undefined);
  };

  /** Rebuilds the list. With `focusIndex`, focus moves to that row, or to the input if none is left. */
  const renderList = async (focusIndex?: number) => {
    const rules = await getSetting(rule);
    // An organization's rules are shown, but cannot be edited.
    const locked = await isLocked(rule);
    form.hidden = locked;
    lock.textContent = locked ? t("setByOrganization") : "";
    // A redraw for a change from elsewhere must not drop keyboard focus.
    const focused = [...list.children].findIndex((row) => row.contains(document.activeElement));
    if (focusIndex === undefined && focused >= 0) focusIndex = focused;
    const rows = Object.entries(rules).map(([name, value]) => {
      const item = el("li");
      item.dataset.domain = name;
      const text = el("span", t("labelledAction", name, verdictLabel(value)));
      // Starts with a domain such as *.example.com, which must read left to right.
      text.dir = "auto";
      const edit = el("button", t("edit"));
      edit.type = "button";
      edit.setAttribute("aria-label", t("editRuleFor", name));
      edit.addEventListener("click", () => {
        editing = name;
        domain.value = name;
        verdict.value = value;
        submit.textContent = t("saveRule");
        cancel.hidden = false;
        showError(undefined);
        domain.focus();
      });
      const remove = el("button", t("remove"));
      remove.type = "button";
      remove.setAttribute("aria-label", t("removeRuleFor", name));
      remove.addEventListener("click", () => void removeRule(name));
      if (locked) item.append(text);
      else item.append(text, " ", edit, " ", remove);
      return item;
    });
    list.replaceChildren(...rows);
    if (focusIndex === undefined) return;
    const target = rows[Math.min(focusIndex, rows.length - 1)];
    if (target) target.querySelector("button")?.focus();
    else domain.focus();
  };

  const removeRule = async (name: string) => {
    const index = [...list.children].findIndex(
      (row) => (row as HTMLElement).dataset.domain === name,
    );
    try {
      // The popup takes the same lock, so no write gets lost.
      await navigator.locks.request(rule.key, async () =>
        setSetting(rule, withoutRule(await getSetting(rule), name)),
      );
      if (editing === name) resetForm();
      status.textContent = "";
      await renderList(Math.max(index, 0));
    } catch (failure) {
      status.textContent = t("ruleRemoveFailed");
      await reportError(feature.id, "remove a site rule", failure);
    }
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      // Checked and written under the lock the popup takes, so no write gets lost.
      const result = await navigator.locks.request(rule.key, async () => {
        const rules = await getSetting(rule);
        const checked = validateDomainPattern(domain.value, rules, editing);
        if (checked.ok) {
          const base = editing ? withoutRule(rules, editing) : rules;
          await setSetting(rule, { ...base, [checked.value]: verdict.value as Verdict });
        }
        return checked;
      });
      if (!result.ok) {
        showError(result.reason);
        domain.focus();
        return;
      }
      resetForm();
      status.textContent = t("ruleSaved");
      await renderList();
    } catch (failure) {
      showError(t("ruleSaveFailed"));
      await reportError(feature.id, "save a site rule", failure);
    }
  });

  cancel.addEventListener("click", () => {
    resetForm();
    domain.focus();
  });

  const lock = el("p");
  section.append(lock, list, form, status);
  // Rules can also change elsewhere, for example by an import.
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && rule.key in changes) void renderList();
  });
  void renderList();
  return section;
}
