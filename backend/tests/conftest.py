def authorize(client):
    """Seed the test application's ephemeral store, never contact the provider."""
    access = client.app.state.sessions.start("fixture-only")
    client.headers["Authorization"] = "Bearer " + access["token"]
