# Mobile upstream ledger

| Stable source | Mobile baseline | Desktop packages | Protocol | Scope |
| --- | --- | --- | --- | --- |
| v0.1.16 | `64fe9a63c` | `13620ab0f` | 2 | Initial port and Noli Mobile 0.2.0 |
| v0.1.17 | `7d83e0cad` | `c13ceb916` | 2 | Selected changes for 0.2.1, including all seven changed native module files |
| v0.1.18 | none yet | `dff33ea57` | 2 | Shared packages only, for machine icons: the app follows their changed APIs and takes upstream's shared thread list layout. No v0.1.18 mobile features are ported |

The 0.2.1 update is a selective port. Use the [feature decisions](decisions.md) and the v0.1.16 baseline for areas left out of this update. The package pin includes desktop 0.2.0 (`4c769bed5`) and the first Friends implementation. An older host on protocol 2 can lack Friends entirely. Only subscribe when the connected machine advertises the feature and the session has read access.

The same desktop pin supplies the usage ledger, subscription comparison, provider pricing and thread statistics contracts. The ledger counts recorded turns independently of the transcript estimates. Older machines can omit plan values or thread statistics.

The two vendored archives are unchanged. The upstream camera and image viewer patch changes are outside this selection. Keep the mobile patches and the existing audits of file writers and outbound hosts. The mobile lint exceptions come from the v0.1.17 legacy test allowlist, narrowed to existing suites that still use test doubles.
