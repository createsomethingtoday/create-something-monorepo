//! # Ground
//!
//! Grounded claims for code. You can't claim something until you've checked it.
//!
//! ## The Problem
//!
//! AI agents are confident. Too confident. They'll tell you two files are
//! "95% similar" without ever comparing them. They'll declare code "dead"
//! without checking who uses it.
//!
//! ## The Solution
//!
//! Ground requires you to check before you claim:
//!
//! ```text
//! compare files → record evidence → claim duplicate → allowed (or blocked)
//! ```
//!
//! ## Usage
//!
//! ```rust,ignore
//! use ground::VerifiedTriad;
//!
//! let mut g = VerifiedTriad::new("./.ground/registry.db")?;
//!
//! // First, compare the files
//! let evidence = g.compute_similarity("utils.ts", "helpers.ts")?;
//!
//! // Then, make a claim (only works if you've compared first)
//! let claim = g.claim_dry_violation("utils.ts", "helpers.ts", "same validation")?;
//! // → Ok if evidence exists and files are similar enough
//! // → Err if you haven't compared them or they're not that similar
//! ```
//!
//! ## What Ground Checks
//!
//! | Check | Question | Command |
//! |-------|----------|---------|
//! | Duplicates | "Are these files the same?" | `ground compare` |
//! | Dead code | "Is this used anywhere?" | `ground count uses` |
//! | Orphans | "Does anything connect to this?" | `ground check connections` |

pub mod computations;
pub mod registry;
pub mod claims;
pub mod mcp;
pub mod exceptions;
pub mod monorepo;
pub mod config;
pub mod report;
pub mod linear;
pub mod ui_resources;
pub mod desire_paths;

use std::path::Path;
use serde::Serialize;
use thiserror::Error;

pub use computations::{SimilarityEvidence, UsageEvidence, ConnectivityEvidence};
pub use registry::VerificationRegistry;
pub use claims::{DryViolation, ExistenceClaim, ConnectivityClaim, ClaimRejected};

pub const GROUND_RECEIPT_SCHEMA_VERSION: &str = "ground-review-receipt.v1";

/// Immutable facts about the compiled Ground artifact.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct BuildInfo {
    pub name: &'static str,
    pub version: &'static str,
    pub source_sha: &'static str,
    pub target_triple: &'static str,
    pub receipt_schema_version: &'static str,
}

pub fn build_info() -> BuildInfo {
    BuildInfo {
        name: "ground",
        version: env!("CARGO_PKG_VERSION"),
        source_sha: env!("GROUND_SOURCE_SHA"),
        target_triple: env!("GROUND_TARGET_TRIPLE"),
        receipt_schema_version: GROUND_RECEIPT_SCHEMA_VERSION,
    }
}

/// Configuration for claim thresholds
#[derive(Debug, Clone)]
pub struct TriadThresholds {
    /// Minimum similarity for DRY violation claim (0.0 - 1.0)
    pub dry_similarity: f64,
    /// Minimum usage count to "earn existence"
    pub rams_min_usage: u32,
    /// Minimum connections to "serve the whole"
    pub heidegger_min_connections: u32,
}

impl Default for TriadThresholds {
    fn default() -> Self {
        Self {
            dry_similarity: 0.80,
            rams_min_usage: 1,
            heidegger_min_connections: 1,
        }
    }
}

/// Main entry point for Verified Triad
pub struct VerifiedTriad {
    registry: VerificationRegistry,
    thresholds: TriadThresholds,
}

#[derive(Error, Debug)]
pub enum VerifiedTriadError {
    #[error("Registry error: {0}")]
    Registry(#[from] registry::RegistryError),
    
    #[error("Computation error: {0}")]
    Computation(#[from] computations::ComputationError),
    
    #[error("Claim rejected: {0}")]
    ClaimRejected(#[from] ClaimRejected),
    
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
}

impl VerifiedTriad {
    /// Create a new Verified Triad instance with SQLite-backed registry
    pub fn new(db_path: impl AsRef<Path>) -> Result<Self, VerifiedTriadError> {
        let registry = VerificationRegistry::new(db_path)?;
        Ok(Self {
            registry,
            thresholds: TriadThresholds::default(),
        })
    }
    
    /// Create with custom thresholds
    pub fn with_thresholds(
        db_path: impl AsRef<Path>,
        thresholds: TriadThresholds,
    ) -> Result<Self, VerifiedTriadError> {
        let registry = VerificationRegistry::new(db_path)?;
        Ok(Self { registry, thresholds })
    }
    
    /// Compute similarity between two files (DRY level)
    pub fn compute_similarity(
        &mut self,
        file_a: impl AsRef<Path>,
        file_b: impl AsRef<Path>,
    ) -> Result<SimilarityEvidence, VerifiedTriadError> {
        let evidence = computations::compute_similarity(file_a.as_ref(), file_b.as_ref())?;
        self.registry.record_similarity(&evidence)?;
        Ok(evidence)
    }
    
    /// Count usages of a symbol (Rams level)
    pub fn count_usages(
        &mut self,
        symbol: &str,
        search_path: impl AsRef<Path>,
    ) -> Result<UsageEvidence, VerifiedTriadError> {
        let evidence = computations::count_usages(symbol, search_path.as_ref())?;
        self.registry.record_usage(&evidence)?;
        Ok(evidence)
    }
    
    /// Analyze connectivity of a module (Heidegger level)
    pub fn analyze_connectivity(
        &mut self,
        module_path: impl AsRef<Path>,
    ) -> Result<ConnectivityEvidence, VerifiedTriadError> {
        let evidence = computations::analyze_connectivity(module_path.as_ref())?;
        self.registry.record_connectivity(&evidence)?;
        Ok(evidence)
    }
    
    /// Claim a DRY violation (requires prior similarity computation)
    pub fn claim_dry_violation(
        &self,
        file_a: impl AsRef<Path>,
        file_b: impl AsRef<Path>,
        reason: impl Into<String>,
    ) -> Result<DryViolation, VerifiedTriadError> {
        let evidence = self.registry.get_similarity(file_a.as_ref(), file_b.as_ref())?
            .ok_or_else(|| ClaimRejected::NoEvidence {
                claim_type: "DRY violation".to_string(),
                suggestion: format!(
                    "Run: ground compare {:?} {:?}",
                    file_a.as_ref(),
                    file_b.as_ref()
                ),
            })?;

        let current = computations::compute_similarity(file_a.as_ref(), file_b.as_ref())?;
        let hashes_match = (current.hash_a == evidence.hash_a && current.hash_b == evidence.hash_b)
            || (current.hash_a == evidence.hash_b && current.hash_b == evidence.hash_a);
        let computation_matches = (current.similarity - evidence.similarity).abs() < f64::EPSILON
            && (current.token_overlap - evidence.token_overlap).abs() < f64::EPSILON
            && (current.line_similarity - evidence.line_similarity).abs() < f64::EPSILON
            && current.ast_similarity == evidence.ast_similarity;
        if !hashes_match || !computation_matches {
            return Err(VerifiedTriadError::ClaimRejected(ClaimRejected::StaleEvidence {
                reason: format!(
                    "content or current-engine computation changed for {:?} or {:?}",
                    file_a.as_ref(),
                    file_b.as_ref()
                ),
            }));
        }
        
        DryViolation::from_evidence(evidence, reason.into(), self.thresholds.dry_similarity)
            .map_err(VerifiedTriadError::ClaimRejected)
    }
    
    /// Claim something doesn't earn existence (requires prior usage computation)
    pub fn claim_no_existence(
        &self,
        symbol: &str,
        reason: impl Into<String>,
    ) -> Result<ExistenceClaim, VerifiedTriadError> {
        let evidence = self.registry.get_usage(symbol)?
            .ok_or_else(|| ClaimRejected::NoEvidence {
                claim_type: "existence".to_string(),
                suggestion: format!("Run: ground count uses {}", symbol),
            })?;

        let current = computations::count_usages(symbol, &evidence.search_path)?;
        if current.usage_count != evidence.usage_count
            || current.definition_count != evidence.definition_count
            || current.actual_usage_count != evidence.actual_usage_count
            || current.type_only_count != evidence.type_only_count
            || current.locations != evidence.locations
        {
            return Err(VerifiedTriadError::ClaimRejected(ClaimRejected::StaleEvidence {
                reason: format!(
                    "search results changed for '{}' under {:?}",
                    symbol, evidence.search_path
                ),
            }));
        }
        
        ExistenceClaim::from_evidence(evidence, reason.into(), self.thresholds.rams_min_usage)
            .map_err(VerifiedTriadError::ClaimRejected)
    }
    
    /// Claim a module is disconnected (requires prior connectivity computation)
    pub fn claim_disconnection(
        &self,
        module_path: impl AsRef<Path>,
        reason: impl Into<String>,
    ) -> Result<ConnectivityClaim, VerifiedTriadError> {
        // The evidence is recorded under the resolved path of the module.
        let recorded_path = module_path.as_ref().canonicalize()
            .unwrap_or_else(|_| module_path.as_ref().to_path_buf());
        let evidence = self.registry.get_connectivity(&recorded_path)?
            .ok_or_else(|| ClaimRejected::NoEvidence {
                claim_type: "disconnection".to_string(),
                suggestion: format!("Run: ground check connections {:?}", module_path.as_ref()),
            })?;

        let current = computations::analyze_connectivity(module_path.as_ref())?;
        if current.is_connected != evidence.is_connected
            || current.incoming_connections != evidence.incoming_connections
            || current.outgoing_connections != evidence.outgoing_connections
            || current.imported_by != evidence.imported_by
            || current.imports != evidence.imports
            || current.architectural != evidence.architectural
        {
            return Err(VerifiedTriadError::ClaimRejected(ClaimRejected::StaleEvidence {
                reason: format!("connectivity changed for {:?}", module_path.as_ref()),
            }));
        }
        
        ConnectivityClaim::from_evidence(
            evidence,
            reason.into(),
            self.thresholds.heidegger_min_connections,
        ).map_err(VerifiedTriadError::ClaimRejected)
    }
    
    /// Get current thresholds
    pub fn thresholds(&self) -> &TriadThresholds {
        &self.thresholds
    }
    
    /// Update thresholds
    pub fn set_thresholds(&mut self, thresholds: TriadThresholds) {
        self.thresholds = thresholds;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;
    
    #[test]
    fn test_claim_without_computation_is_rejected() {
        let dir = tempdir().unwrap();
        let db_path = dir.path().join("test.db");
        let vt = VerifiedTriad::new(&db_path).unwrap();
        
        // Attempt to claim without computing first
        let result = vt.claim_dry_violation("a.ts", "b.ts", "looks similar");
        
        assert!(result.is_err());
        match result.unwrap_err() {
            VerifiedTriadError::ClaimRejected(ClaimRejected::NoEvidence { .. }) => {}
            _ => panic!("Expected NoEvidence error"),
        }
    }

    #[test]
    fn test_duplicate_claim_rejects_evidence_after_file_content_changes() {
        let dir = tempdir().unwrap();
        let db_path = dir.path().join("test.db");
        let file_a = dir.path().join("a.ts");
        let file_b = dir.path().join("b.ts");
        let duplicate = "export function total(values: number[]) {\n  return values.reduce((sum, value) => sum + value, 0);\n}\n";
        std::fs::write(&file_a, duplicate).unwrap();
        std::fs::write(&file_b, duplicate).unwrap();

        let mut vt = VerifiedTriad::new(&db_path).unwrap();
        vt.compute_similarity(&file_a, &file_b).unwrap();
        std::fs::write(&file_b, "export const unrelated = true;\n").unwrap();

        let result = vt.claim_dry_violation(&file_a, &file_b, "duplicate");
        assert!(matches!(
            result,
            Err(VerifiedTriadError::ClaimRejected(ClaimRejected::StaleEvidence { .. }))
        ));
    }

    #[test]
    fn test_dead_code_claim_rejects_evidence_after_search_scope_changes() {
        let dir = tempdir().unwrap();
        let db_path = dir.path().join("test.db");
        std::fs::write(
            dir.path().join("definition.ts"),
            "export const candidate = 1;\n",
        )
        .unwrap();

        let mut vt = VerifiedTriad::new(&db_path).unwrap();
        vt.count_usages("candidate", dir.path()).unwrap();
        std::fs::write(
            dir.path().join("consumer.ts"),
            "import { candidate } from './definition';\nconsole.log(candidate);\n",
        )
        .unwrap();

        let result = vt.claim_no_existence("candidate", "unused");
        assert!(matches!(
            result,
            Err(VerifiedTriadError::ClaimRejected(ClaimRejected::StaleEvidence { .. }))
        ));
    }
}
