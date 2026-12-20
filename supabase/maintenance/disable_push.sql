select cron.unschedule(jobid) from cron.job where jobname='procount-push';
