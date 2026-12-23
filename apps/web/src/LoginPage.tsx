/**
 * 로그인 페이지 (2-5): Vault 로그인 허용 그룹(KPI)에 속한 PDM 계정으로 로그인.
 */
import { useEffect, useState, type FormEvent } from "react";
import { Alert, Box, Button, Card, CardContent, CircularProgress, Stack, TextField, Typography } from "@mui/material";
import { IS_DEMO, type Api, type AuthInfo, type Me } from "./api";

export function LoginPage({ api, onLogin, notice }: { api: Api; onLogin: (me: Me) => void; notice?: string | null }) {
  const [info, setInfo] = useState<AuthInfo | null>(null);
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.authInfo().then(setInfo, () => setInfo(null));
  }, [api]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onLogin(await api.login(user.trim(), password));
    } catch (err) {
      setError((err as Error).message);
      setPassword("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box minHeight="100vh" display="flex" alignItems="center" justifyContent="center" bgcolor="#f5f7fa" px={2}>
      <Card variant="outlined" sx={{ width: "100%", maxWidth: 400 }}>
        <CardContent sx={{ p: 4 }}>
          <Typography fontSize={15} fontWeight={700} letterSpacing={1} color="text.secondary">SOLKO</Typography>
          <Typography fontSize={26} fontWeight={800} color="primary.dark" mb={0.5}>KPI Dashboard</Typography>
          <Typography variant="body2" color="text.secondary" mb={3}>
            {info ? <>Vault <b>{info.vault}</b>의 <b>{info.loginGroup}</b> 그룹에 속한 PDM 계정으로 로그인하세요.</> : "PDM 계정으로 로그인하세요."}
          </Typography>

          {IS_DEMO && (
            <Alert severity="info" sx={{ mb: 2 }}>
              미리보기: <b>Admin</b>(관리자) 또는 <b>baeksh</b>로 로그인하세요. 비밀번호는 아무거나 입력하면 됩니다.
            </Alert>
          )}
          {notice && !error && <Alert severity="warning" sx={{ mb: 2 }}>{notice}</Alert>}
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

          <form onSubmit={submit}>
            <Stack spacing={2}>
              <TextField id="login-user" label="PDM 계정" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" autoFocus required fullWidth />
              <TextField id="login-password" label="비밀번호" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required fullWidth />
              <Button type="submit" variant="contained" size="large" disabled={busy || !user || !password}>
                {busy ? <CircularProgress size={22} color="inherit" /> : "로그인"}
              </Button>
            </Stack>
          </form>
          <Typography variant="caption" color="text.secondary" display="block" mt={3}>
            로그인 확인에는 몇 초가 걸릴 수 있습니다. 비밀번호를 5번 틀리면 5분 동안 잠깁니다.
          </Typography>
        </CardContent>
      </Card>
    </Box>
  );
}
