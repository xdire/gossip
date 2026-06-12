package email

import (
	"fmt"
	"net/smtp"

	emailpkg "github.com/jordan-wright/email"
)

type Sender struct {
	Host string
	Port int
	User string
	Pass string
	From string
}

func NewSender(host string, port int, user, pass, from string) *Sender {
	return &Sender{
		Host: host,
		Port: port,
		User: user,
		Pass: pass,
		From: from,
	}
}

func (s *Sender) SendAuthCode(to, code string) error {
	e := emailpkg.NewEmail()
	e.From = s.From
	e.To = []string{to}
	e.Subject = "Gossip Login Code"
	e.HTML = []byte(fmt.Sprintf(`
		<div style="font-family: sans-serif; max-width: 400px; margin: 0 auto; padding: 20px;">
			<h2 style="color: #e8744f;">Gossip Login</h2>
			<p>Your verification code is:</p>
			<div style="font-size: 32px; font-weight: bold; letter-spacing: 8px; 
			            padding: 16px; background: #f8f4f0; border-radius: 8px; 
			            text-align: center; color: #2d2d2d;">
				%s
			</div>
			<p style="color: #888; font-size: 12px; margin-top: 16px;">
				This code expires in 10 minutes. If you didn't request this, ignore this email.
			</p>
		</div>
	`, code))

	addr := fmt.Sprintf("%s:%d", s.Host, s.Port)

	// If no credentials, try without auth (for local dev SMTP)
	if s.User == "" {
		return e.Send(addr, nil)
	}
	auth := smtp.PlainAuth("", s.User, s.Pass, s.Host)
	return e.Send(addr, auth)
}
