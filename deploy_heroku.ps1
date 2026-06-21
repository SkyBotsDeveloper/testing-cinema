$env:LIVE_BASE_URL = "https://cinemaos.tech"
Write-Host "LIVE_BASE_URL set to $env:LIVE_BASE_URL"
Write-Host "Run: git add . && git commit -m 'prepare deploy' && git push heroku main"