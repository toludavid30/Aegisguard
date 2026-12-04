// Stands in for the optional payment add-on packages that @coinbase/cdp-sdk imports (see optional-modules.ts). They are not
// installed and AegisGuard never calls them, but a bundler needs every named import to exist. Each export is a function
// that throws if it is ever used, so a code path that did reach one would fail loudly instead of doing something unexpected.
// Nothing in src/ imports this file; stubs.test.ts fails if anything does.
const unavailable = (name: string) => (): never => {
  throw new Error(`${name} is an optional add-on that is not installed`);
};

export const AuthCaptureEvmScheme = unavailable("AuthCaptureEvmScheme");
export const BUILDER_CODE = unavailable("BUILDER_CODE");
export const BUILDER_CODE_PATTERN = unavailable("BUILDER_CODE_PATTERN");
export const BUILDER_CODE_SCHEMA = unavailable("BUILDER_CODE_SCHEMA");
export const BatchSettlementEvmScheme = unavailable("BatchSettlementEvmScheme");
export const BuilderCodeClientExtension = unavailable("BuilderCodeClientExtension");
export const ExactEvmScheme = unavailable("ExactEvmScheme");
export const ExactEvmSchemeV1 = unavailable("ExactEvmSchemeV1");
export const ExactSvmScheme = unavailable("ExactSvmScheme");
export const ExactSvmSchemeV1 = unavailable("ExactSvmSchemeV1");
export const HTTPFacilitatorClient = unavailable("HTTPFacilitatorClient");
export const PaymentRequirementsV1Schema = unavailable("PaymentRequirementsV1Schema");
export const PaymentRequirementsV2Schema = unavailable("PaymentRequirementsV2Schema");
export const UptoEvmScheme = unavailable("UptoEvmScheme");
export const UptoSvmScheme = unavailable("UptoSvmScheme");
export const bazaarResourceServerExtension = unavailable("bazaarResourceServerExtension");
export const builderCodeResourceServerExtension = unavailable("builderCodeResourceServerExtension");
export const paymentMiddlewareFromConfig = unavailable("paymentMiddlewareFromConfig");
export const paymentMiddlewareFromHTTPServer = unavailable("paymentMiddlewareFromHTTPServer");
export const toClientEvmSigner = unavailable("toClientEvmSigner");
export const wrapFetchWithPayment = unavailable("wrapFetchWithPayment");
export const x402Client = unavailable("x402Client");
export const x402HTTPResourceServer = unavailable("x402HTTPResourceServer");
export const x402ResourceServer = unavailable("x402ResourceServer");
export const registerExactEvmScheme = unavailable("registerExactEvmScheme");
