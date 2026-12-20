export const errorText = (error: unknown) => error instanceof Error ? error.message : "Your work could not be saved. Please retry.";
