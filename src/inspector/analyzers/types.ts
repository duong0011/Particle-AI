// Analysis contract: evidence, findings and per-emitter metrics (docs/particle-inspector-spec.md, sections 7–8).

export const ANALYSIS_SCHEMA = "ps-inspector-analysis/1";

/** How a value is known (spec 8.2). */
export type Classification = "observed" | "derived" | "declared" | "hypothesis" | "verified_cause" | "unknown";
export type Verdict = "match" | "mismatch" | "not_testable";
export type Severity = "high" | "medium" | "info";
export type RuleId = "R1" | "R2" | "R3" | "R4" | "R5" | "R6" | "R7";

/** Robust summary of a set of values. */
export interface Stats {
    n: number;
    min: number;
    p5: number;
    median: number;
    p95: number;
    max: number;
}

export interface Declared {
    /** JSON pointer into recipe.json, e.g. /emitters/2/opacityCurve. */
    field: string;
    value: unknown;
    /** Where toUnityData put it (unity-data.json), e.g. colorOverLifetime.color. */
    unity?: string;
}

/** Evidence before ids are assigned; `key` is unique and stable: "<emitter or effect>:<metric>". */
export interface EvidenceDraft {
    key: string;
    emitter_id: string | null;
    metric: string;
    classification: Classification;
    time_range_s: [number, number] | null;
    method: string;
    value: unknown;
    declared?: Declared;
    verdict?: Verdict;
    tolerance?: string;
    /** Where the raw data is, in the run folder. */
    locator?: string;
    limitations: string[];
}

export interface Evidence extends Omit<EvidenceDraft, "key"> {
    id: string;
    key: string;
}

export interface FindingDraft {
    rule: RuleId;
    emitter_ids: string[];
    time_range_s: [number, number] | null;
    severity: Severity;
    measurement: string;
    threshold: string | null;
    classification: Classification;
    evidence_keys: string[];
    recipe_refs: string[];
    cause_hypothesis?: string;
    /** Exception that may make this intended (spec 8.1). */
    exception?: string;
    next_query: string;
    limitations: string[];
}

export interface Finding extends Omit<FindingDraft, "evidence_keys"> {
    id: string;
    evidence_ids: string[];
}

export interface ConformanceSummary {
    match: number;
    mismatch: number;
    not_testable: number;
}

export interface EmitterAnalysis {
    id: string;
    blend: "additive" | "alpha";
    conformance: ConformanceSummary;
    /** Metric name → evidence id, for this emitter. */
    evidence: Record<string, string>;
}

export interface Analysis {
    schema: typeof ANALYSIS_SCHEMA;
    /** Hash of the analyzer code; a stored analysis with another version is recomputed. */
    analyzer_version: string;
    recipe_name: string;
    seed: number;
    dt_s: number;
    effect_evidence: Record<string, string>;
    emitters: EmitterAnalysis[];
    evidence: Evidence[];
    findings: Finding[];
}
