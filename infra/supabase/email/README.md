# E-mails do Supabase Auth pelo Resend

- Remetente: `Gestão de Retífica <nao-responda@mail.autoprates.com.br>` (domínio verificado no Resend).
- SMTP do GoTrue: `smtp.resend.com:465`, usuário `resend`, senha = chave de API do Resend (`SMTP_PASS` no `.env` do Supabase).
- Modelos em português em `templates/`, servidos para o GoTrue pelo container interno `supabase-mail-templates` (nginx, só na rede do Supabase).
- Os links dos e-mails vão direto para `/auth/confirmar` do app com `token_hash`, então funcionam mesmo abertos em outro aparelho (não dependem do PKCE).

## Instalação / troca da chave

Na VPS, como root (com `email-resend/` e o script copiados para `/root`):

```bash
bash /root/configurar-email.sh
```

O script pede a chave sem mostrar na tela, testa no Resend antes de mudar qualquer coisa, guarda cópia dos `.env`, grava a chave no Supabase (`SMTP_PASS`) e no app (`RESEND_API_KEY`), sobe o Auth e o app e roda os testes: cadastro, "Esqueci minha senha" e os links de confirmação e de nova senha abrindo no app. Os usuários de teste (`delivered+...@resend.dev`) são apagados no fim.
