# 앱 버전 업데이트

앱 버전을 업데이트하고, 선택적으로 강제 업데이트를 설정합니다.

## Usage

```
/update-version <version> [--force]
```

**옵션:**
- `--force`: Convex `appVersions` 테이블에 강제 업데이트 레코드를 추가/활성화합니다.

**예시:**
```bash
# 버전만 올리기
/update-version 1.7.0

# 버전 올리기 + 강제 업데이트 설정
/update-version 1.7.0 --force
```

## 절차

### 1단계: 버전 변경

아래 파일의 버전을 모두 지정된 버전으로 맞춥니다:

- `package.json`의 `"version"`
- `apps/vega/manifest.toml`의 `[package]` `version`
- `apps/vega/package.json`의 `"version"`
- `apps/vega/package-lock.json` 맨 위와 `packages[""]`의 `"version"`

### 2단계: (--force 옵션일 때만) Convex 강제 업데이트 설정

Convex dev 서버에 push 후 mutation을 실행합니다:

```bash
npx convex dev --once --typecheck=disable
npx convex run appVersion/mutations:setForceUpdate '{"version": "<버전>", "shouldUpdate": true}'
```

prod에도 반영합니다. **prod 명령은 메인테이너의 승인을 받은 뒤에만 실행합니다.**
`setForceUpdate`는 이미 prod에 있으므로 배포 없이 실행하면 됩니다:

```bash
npx convex run --prod appVersion/mutations:setForceUpdate '{"version": "<버전>", "shouldUpdate": true}'
```

`--prod`가 없으면 dev에 기록됩니다. Convex 로그인이 필요하고, `.env.prod`를
읽어 `CONVEX_DEPLOYMENT`로 넘기지 않습니다.

### 3단계: 결과 안내

버전 변경 결과를 보여주고, `--force`인 경우 강제 업데이트가 설정되었음을 알립니다.

**주의:** `--force`는 스토어에 해당 버전이 이미 배포된 상태에서만 사용해야 합니다. 그렇지 않으면 사용자가 업데이트할 수 없는 상태에서 강제 업데이트 모달을 보게 됩니다.

## 관련 파일

| 파일 | 역할 |
|------|------|
| `package.json` | 앱 버전 (`version` 필드) |
| `apps/vega/manifest.toml`, `package.json`, `package-lock.json` | Vega 셸 버전 |
| `config.ts` | `appVersion` export |
| `convex/appVersion/mutations.ts` | `setForceUpdate` mutation |
| `convex/appVersion/queries.ts` | `getForceUpdateVersion` 쿼리 |
| `src/modals/ForceUpdateModal.tsx` | 강제 업데이트 UI 모달 |
