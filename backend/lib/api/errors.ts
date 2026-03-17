export class ApiClientError extends Error {
  readonly status?: number;
  readonly code: "network" | "http" | "unauthorized" | "invalid_response";

  constructor(
    message: string,
    code: ApiClientError["code"],
    options?: { status?: number; cause?: unknown },
  ) {
    super(message, options?.cause ? { cause: options.cause } : undefined);
    this.name = "ApiClientError";
    this.code = code;
    this.status = options?.status;
  }
}

export class UnauthorizedApiError extends ApiClientError {
  constructor(message = "Unauthorized API response. Reauthentication required.") {
    super(message, "unauthorized", { status: 401 });
    this.name = "UnauthorizedApiError";
  }
}

