const POOL_FLASH_ARTIFACT = "AtomicIchiPoolFlashExecutor";
const MORPHO_V3_ARTIFACT = "AtomicIchiMorphoV3Executor";
const LEGACY_BASE_ARTIFACT = "AtomicIchiPancakeMorphoExecutor";
const HYPEREVM_ARTIFACTS = Object.freeze([
  "AtomicIchiMorphoV3HyperRouterExecutor",
  "AtomicIchiMorphoV3HyperSolidlyExecutor",
  "AtomicIchiMorphoV3HyperAlgebraExecutor",
  "AtomicIchiMorphoV3HyperAlgebraTwoHopExecutor",
]);

const FIXED_PROFILES = Object.freeze({
  "flare-pool-flash": Object.freeze({
    chainId: 14,
    artifactName: POOL_FLASH_ARTIFACT,
  }),
  "base-morpho-pancake": Object.freeze({
    chainId: 8_453,
    artifactName: LEGACY_BASE_ARTIFACT,
  }),
  "bsc-aave-pancake": Object.freeze({
    chainId: 56,
    artifactName: POOL_FLASH_ARTIFACT,
  }),
  "sonic-silo-shadow": Object.freeze({
    chainId: 146,
    artifactName: POOL_FLASH_ARTIFACT,
  }),
  "citrea-algebra-path": Object.freeze({
    chainId: 4_114,
    artifactName: POOL_FLASH_ARTIFACT,
  }),
  "ink-pool-flash": Object.freeze({
    chainId: 57_073,
    artifactName: POOL_FLASH_ARTIFACT,
  }),
});

/** Binds one exact-audit profile to the only reviewed executor artifacts. */
export function exactAuditProfileBinding(profile, chainId) {
  if (typeof profile !== "string" || profile.length === 0) {
    throw new TypeError("exact audit profile is required");
  }
  if (!Number.isSafeInteger(chainId) || chainId <= 0) {
    throw new TypeError("exact audit chainId must be a positive safe integer");
  }
  if (profile === "canonical-morpho-v3") {
    if (chainId === 999) {
      return Object.freeze({
        profile,
        chainId,
        artifactNames: HYPEREVM_ARTIFACTS,
        selectsArtifactForCandidate: true,
      });
    }
    if (chainId === 1 || chainId === 8_453) {
      return Object.freeze({
        profile,
        chainId,
        artifactNames: Object.freeze([MORPHO_V3_ARTIFACT]),
        selectsArtifactForCandidate: false,
      });
    }
  } else {
    const fixed = FIXED_PROFILES[profile];
    if (fixed?.chainId === chainId) {
      return Object.freeze({
        profile,
        chainId,
        artifactNames: Object.freeze([fixed.artifactName]),
        selectsArtifactForCandidate: false,
      });
    }
  }
  throw new Error(
    `unsupported exact audit profile ${profile} for chain ${chainId}`,
  );
}
