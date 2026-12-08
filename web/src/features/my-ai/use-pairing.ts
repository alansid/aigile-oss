// 新電腦：網頁發一次性碼放進指令（10 分鐘、用一次），電腦跑完網頁自己跳出配上哪台
import { useEffect, useEffectEvent, useState } from 'react';
import { api } from '../../shared/api/api';
import { LAUNCHER_CLI } from './tools';

export interface Paired {
  launcherId: string;
  name: string;
  platform: string;
  folder: string;
}
type Status = Paired & { used?: boolean; expired?: boolean };

export function usePairing(active: boolean, onPaired: (p: Paired) => void) {
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  const [round, setRound] = useState(0);
  const paired = useEffectEvent(onPaired); // 換了 callback 不重開輪詢

  useEffect(() => {
    if (!active || otp || expired) return;
    let gone = false;
    api<{ otp: string }>('/api/launcher/otp', { method: 'POST' }).then(
      r => !gone && (setError(''), setOtp(r.otp)),
      (e: Error) => !gone && setError(e.message),
    );
    return () => void (gone = true);
  }, [active, otp, expired, round]);

  useEffect(() => {
    if (!active || !otp) return;
    let gone = false;
    let timer = 0;
    const check = async () => {
      try {
        const st = await api<Status>('/api/launcher/otp/status', { method: 'POST', body: { otp } });
        if (gone) return;
        if (st.expired) {
          setOtp('');
          setExpired(true);
        } else if (st.used) {
          setOtp('');
          paired(st);
        } else timer = window.setTimeout(check, 2000);
      } catch {
        if (!gone) timer = window.setTimeout(check, 4000); // 網路抖一下：晚點再問
      }
    };
    timer = window.setTimeout(check, 2000);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [active, otp]);

  return {
    command: otp ? `echo ${otp} | ${LAUNCHER_CLI} ${location.origin} --otp-stdin` : '',
    error,
    expired,
    renew: () => {
      setError('');
      setExpired(false);
      setRound(n => n + 1);
    },
  };
}
