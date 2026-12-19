export const ARENA_URL = "https://arena.ai/";
export const ARENA_SOURCE_LABEL = "arena.ai";
export const ARENA_NOTICE = "ArenaLink does not read or send anything to arena.ai.";

export function getHandoffInfo() {
  return {
    url: ARENA_URL,
    source_label: ARENA_SOURCE_LABEL,
    notice: ARENA_NOTICE,
    manual_only: true,
  };
}
