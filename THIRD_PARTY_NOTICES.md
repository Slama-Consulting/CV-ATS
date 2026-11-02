# Third-party notices

This site is built on the work of others. This file lists what is adapted from or shipped with it.
The project itself has no license yet: **License: to be chosen by the owner.**

## 1. /hiring-panel (persona and prompt logic, adapted)

The reviewer personas and the prompt logic of the review rooms are adapted from the
[/hiring-panel](https://github.com/alexyc9381/hiring-panel-skill) skill by Alex Chen (@nocodealex), released under the MIT license.
The license text below is copied verbatim from `hiring-panel-skill/LICENSE`.

```text
MIT License

Copyright (c) 2026 Alex Chen (@nocodealex, https://chen.media)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 2. career-ops (evaluation flow and rules, adapted)

The offer evaluation of the "Find missions" feature is adapted from
[career-ops](https://github.com/santifer/career-ops) by Santiago Fernández de Valderrama, released under the MIT license.
What was adapted is the method, rewritten for this site: the evaluation flow (rule score first, full report afterwards), the
structure of the A-G report (`modes/oferta.md`), the score rules (remote and day-rate tiers, `modes/_profile.md`) and the
cover-letter rules. No code was copied from career-ops: the prompts, the rules and the code of this site are written here.
The license text below is copied verbatim from `career-ops/LICENSE`.

```text
MIT License

Copyright (c) 2026 Santiago Fernández de Valderrama

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 3. Runtime dependencies

Licenses are those declared in each package's `package.json` (installed versions, from `package-lock.json`).

| Package | Version | License (declared) | Notes |
| --- | --- | --- | --- |
| `@anthropic-ai/sdk` | 0.135.0 | MIT | Calls api.anthropic.com from the browser with the user's own key. |
| `gsap` | 3.15.0 | GreenSock standard "no charge" license | See below. |
| `mammoth` | 1.13.0 | BSD-2-Clause | DOCX text extraction. |
| `pdfjs-dist` | 6.4.299 | Apache-2.0 | PDF text extraction and page rendering (library and worker). |

Development-only tools (vite, vitest, typescript, jsdom, docx, pdf-lib) are not shipped in `dist/`.
The local engine (`engine/`) is not shipped in `dist/` either: see section 4.

### Transitive dependencies

The built bundle in `dist/` also contains code from the dependencies of the packages above, for
example mammoth → `jszip` (dual-licensed **MIT or GPL-3.0-or-later**; the owner can rely on the
MIT option), `pako` (MIT and Zlib), `underscore`, `xmlbuilder`, `lop`, `@xmldom/xmldom`. (`bluebird` is
not in the installed tree of mammoth 1.13.0.)

Full list of the installed transitive production dependencies, generated from `package-lock.json`
(production entries only) with the `license` field read from each installed `package.json`.
Not every one ends up in `dist/`: the optional `@napi-rs/canvas` packages are a Node-only
canvas for pdf.js, and `argparse` / `sprintf-js` serve mammoth's command-line tool; they are
listed for completeness. Platform-specific optional packages that are not installed are omitted.

| Package | Version | License (declared) |
| --- | --- | --- |
| `@babel/runtime` | 7.29.10 | MIT |
| `@napi-rs/canvas` | 1.1.0 | MIT (optional) |
| `@napi-rs/canvas-win32-x64-msvc` | 1.1.0 | MIT (optional) |
| `@opentelemetry/api` | 1.10.0 | Apache-2.0 |
| `@stablelib/base64` | 1.0.1 | MIT |
| `@xmldom/xmldom` | 0.8.15 | MIT |
| `argparse` | 1.0.10 | MIT |
| `base64-js` | 1.5.1 | MIT |
| `core-util-is` | 1.0.3 | MIT |
| `dingbat-to-unicode` | 1.0.2 | BSD-2-Clause |
| `duck` | 0.1.12 | BSD |
| `fast-sha256` | 1.3.0 | Unlicense |
| `immediate` | 3.0.6 | MIT |
| `inherits` | 2.0.4 | ISC |
| `isarray` | 1.0.0 | MIT |
| `json-schema-to-ts` | 3.1.1 | MIT |
| `jszip` | 3.10.2 | (MIT OR GPL-3.0-or-later) |
| `lie` | 3.3.0 | MIT |
| `lop` | 0.4.2 | BSD-2-Clause |
| `option` | 0.2.4 | BSD-2-Clause |
| `pako` | 1.0.11 | (MIT AND Zlib) |
| `process-nextick-args` | 2.0.1 | MIT |
| `readable-stream` | 2.3.8 | MIT |
| `safe-buffer` | 5.1.2 | MIT |
| `setimmediate` | 1.0.5 | MIT |
| `sprintf-js` | 1.0.3 | BSD-3-Clause |
| `standardwebhooks` | 1.1.1 | MIT |
| `string_decoder` | 1.1.1 | MIT |
| `ts-algebra` | 2.0.0 | MIT |
| `underscore` | 1.13.8 | MIT |
| `util-deprecate` | 1.0.2 | MIT |
| `xmlbuilder` | 10.1.1 | MIT |

### gsap (GreenSock standard "no charge" license)

The installed package does not contain a LICENSE file. Its `package.json` declares
"Standard 'no charge' license: https://gsap.com/standard-license", its README says the same
("GreenSock's standard "no charge" license can be viewed at https://gsap.com/standard-license")
and gives "Copyright (c) 2008-2026, GreenSock. All rights reserved.". The source header of
`gsap-core.js` reads: "@license Copyright 2008-2026, GreenSock. All rights reserved. Subject to the
terms at https://gsap.com/standard-license".

The terms themselves live at that URL and are **not reproduced or summarised here**: they were not
available in the installed files. This project uses only the core library (`gsap`), no premium plugin.
The owner should read https://gsap.com/standard-license before publishing, in particular the
conditions that apply to the intended use.

### @anthropic-ai/sdk (MIT)

```text
Copyright 2023 Anthropic, PBC.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

### mammoth (BSD-2-Clause)

```text
Copyright (c) 2013, Michael Williamson
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met: 

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer. 
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution. 

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### pdfjs-dist (Apache-2.0)

```text

                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS
```

## 4. Local engine (`engine/`, not part of `dist/`)

The optional local engine is a separate package (`engine/package.json`) that the user installs and runs on their own computer.
Nothing of it is in the built site. Its only runtime dependency is Playwright; the declared licenses are those of the installed
packages (`engine/package-lock.json`).

| Package | Version | License (declared) | Notes |
| --- | --- | --- | --- |
| `playwright` | 1.64.1 | Apache-2.0 | Drives the Chromium used to read Free-Work. |
| `playwright-core` | 1.64.1 | Apache-2.0 | Installed with `playwright`. |

Development-only tools of the engine, not shipped: `tsx` 4.23.15 (MIT), `typescript` 6.0.3 (Apache-2.0), `vitest` 5.0.5 (MIT),
`@types/node` 24.19.2 (MIT). Their own dependencies are not listed here.

### playwright (Apache-2.0)

The license file is the standard Apache License, Version 2.0 (the full text is reproduced above under pdfjs-dist). Its `NOTICE` file and
the appendix at the end of its `LICENSE` read as follows, copied verbatim:

```text
Playwright
Copyright (c) Microsoft Corporation

This software contains code derived from the Puppeteer project (https://github.com/puppeteer/puppeteer),
available under the Apache 2.0 license (https://github.com/puppeteer/puppeteer/blob/master/LICENSE).

   Portions Copyright (c) Microsoft Corporation.
   Portions Copyright 2017 Google Inc.

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
```
