# Docker Hub Steps

## 1. Build the image locally

```powershell
docker build -t chatbot-llm:1.0.0 .
```

## 2. Test the image locally

```powershell
docker run --rm -p 3000:3000 `
  -e PORT=3000 `
  -e HOST=0.0.0.0 `
  --add-host=host.docker.internal:host-gateway `
  -e "LM_STUDIO_URLS=http://host.docker.internal:1234,http://127.0.0.1:1234" `
  -e "OLLAMA_URLS=http://host.docker.internal:11434,http://127.0.0.1:11434" `
  chatbot-llm:1.0.0
```

Open `http://localhost:3000`.

## 3. Log in to Docker Hub

```powershell
docker login
```

## 4. Tag the image

Replace `ton-compte` with your Docker Hub username.

```powershell
docker tag chatbot-llm:1.0.0 ton-compte/chatbot-llm:1.0.0
docker tag chatbot-llm:1.0.0 ton-compte/chatbot-llm:latest
```

## 5. Push the image

```powershell
docker push ton-compte/chatbot-llm:1.0.0
docker push ton-compte/chatbot-llm:latest
```

## 6. Pull it on the VM

```powershell
docker pull ton-compte/chatbot-llm:latest
```

## 7. Run it on the VM

```powershell
docker run -d --name chatbot-llm -p 3000:3000 `
  -e PORT=3000 `
  -e HOST=0.0.0.0 `
  --add-host=host.docker.internal:host-gateway `
  -e "LM_STUDIO_URLS=http://host.docker.internal:1234,http://127.0.0.1:1234" `
  -e "OLLAMA_URLS=http://host.docker.internal:11434,http://127.0.0.1:11434" `
  ton-compte/chatbot-llm:latest
```

## 8. Optional: run with Compose

```powershell
docker compose up -d --build
```

## VM deployment with a YAML file

Use this when you already pushed the image to Docker Hub and want to run it in your VM on a fixed port.

1. Create or keep the file `docker-compose.vm.yml` in the VM folder.

2. Put this content in it:

```yaml
services:
  chat_llm:
    image: mohamed067/chat_llm:latest
    container_name: chat_llm
    ports:
      - "4000:5000"
    extra_hosts:
      - "host.docker.internal:host-gateway"
    environment:
      NODE_ENV: production
      PORT: "5000"
      HOST: "0.0.0.0"
      LM_STUDIO_URLS: "http://host.docker.internal:1234"
      OLLAMA_URLS: "http://host.docker.internal:11434"
    restart: unless-stopped
```

3. Pull the image in the VM:

```powershell
docker pull mohamed067/chat_llm:latest
```

4. Start the stack:

```powershell
docker compose -f docker-compose.vm.yml up -d
```

5. Open the app on the VM:

```text
http://localhost:4000
```

6. Check the API health:

```powershell
Invoke-RestMethod http://localhost:4000/api/health
```

7. If no models appear, verify that LM Studio and Ollama are actually listening from the VM network, not only on `127.0.0.1`.

## Notes

- On Windows Docker Desktop, `host.docker.internal` usually works automatically.
- On a Linux VM, add `--add-host=host.docker.internal:host-gateway` or the `extra_hosts` line from `docker-compose.yml`.
- `LM_STUDIO_URLS` and `OLLAMA_URLS` can contain several addresses separated by `;` or `,`.
- If LM Studio or Ollama run on the VM, make sure they are bound to `0.0.0.0` or the VM network IP, otherwise the container will not reach them.
- The app listens on `0.0.0.0` inside the container so port 3000 is exposed correctly.