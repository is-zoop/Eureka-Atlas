import type { WpsApplication } from "./lib/host.ts";

declare global {
  interface Window {
    Application?: WpsApplication;
    FlareXOnLoad: () => boolean;
    FlareXOpenPane: () => boolean;
    FlareXAbout: () => boolean;
    FlareXUpdateAll: () => boolean;
    FlareXGetOverwrite: () => boolean;
    FlareXSetOverwrite: () => boolean;
    FlareXGetImage: (control: { Id: string }) => string;
  }
}
