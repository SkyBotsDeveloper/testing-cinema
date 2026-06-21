# Set env and run vercel deploy (requires Vercel CLI installed and logged in)
$env:LIVE_BASE_URL = "https://cinemaos.tech"
Write-Host "LIVE_BASE_URL set to $env:LIVE_BASE_URL"
Write-Host "Running: vercel --prod"
vercel --prod